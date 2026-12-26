import {
  InvalidOrder,
  KhanSmsIncoming,
  type OrderId,
  PaymentConflict,
  PaymentId,
  type PlaceOrder,
  type ProductId,
  ProductUnavailable,
  QPayInvoiceId,
  QPayUnavailable,
  WeSendUnavailable,
  WrongOrderStatus,
} from "@amerik/contracts";
import { MetaCapiPort, QPayPort, TelegramPort, WeSendPort } from "@amerik/core";
import { notify, schema } from "@amerik/db";
import { eq } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";

import { cancelOrder, markShipped, placeOrder, recordPayment } from "../domain/orders.ts";
import { getOrder, listOrders } from "../domain/inbox.ts";
import { cancelExpiredPrepayOrders, reopenOrder } from "../domain/unpaid-orders.ts";
import { openTestShop, utcDate, withPorts } from "../test-shop.ts";
import {
  assignKhanCredit,
  checkIphoneHeartbeat,
  ingestKhanSms,
  recordDeviceHeartbeat,
} from "./khan-sms.ts";
import { dispatchOutbox, metaCapiLayer, telegramLayer, wesendLayer } from "./outbox.ts";
import { sweepQPayInvoices } from "./qpay.ts";

const { khanBankCredits, orders, outbox, payments, products, storeConfig } = schema;

const FIXED_ISO = "2026-12-21T06:00:00.000Z";

const FIXED_NIGHT_ISO = "2026-12-20T19:00:00.000Z";

describe("khan-sms, heartbeat, outbox dispatcher, and v2.2 order rules", () => {
  const { run, runExit, failureOf, query, createProduct, stockOf, orderOf, clearOrders } =
    openTestShop(FIXED_ISO);

  let productId: ProductId;
  let config: typeof storeConfig.$inferSelect;

  const place = (order: Partial<PlaceOrder>) =>
    placeOrder(
      {
        source: "phone",
        terms: "prepay",
        fulfillment: "courier",
        deliveryFee: config.deliveryFee,
        lines: [{ productId, quantity: 1 }],
        ...order,
      },
      "mom",
    );

  const dispatchWith = (ports: Layer.Layer<never>, time?: string) =>
    run(withPorts(dispatchOutbox(), ports), time);

  const outboxRows = () => query((db) => db.select().from(outbox));

  beforeAll(async () => {
    [config] = await query((db) => db.select().from(storeConfig));
    productId = await createProduct("khan-omega-3-90", { price: 55_000, stock: 20 });
  });

  beforeEach(async () => {
    await clearOrders();
    await query((db) => db.update(products).set({ stock: 20 }).where(eq(products.id, productId)));
  });

  it("enforces v2.2 order source/COD rules and silences unpaid web notifications", async () => {
    expect(await failureOf(place({ source: "web", terms: "cod" }))).toEqual(
      new InvalidOrder({ reason: "cod_not_allowed" }),
    );

    const webPrepay = await run(place({ source: "web" }));

    expect(webPrepay.total).toBe(62000);
    expect(await outboxRows()).toHaveLength(0);

    const botCod = await run(place({ source: "messenger_bot", terms: "cod" }));

    expect(botCod.total).toBe(62000);

    const botOutbox = await outboxRows();
    expect(botOutbox).toHaveLength(1);
    expect(botOutbox[0]?.kind).toBe("order_placed");
  });

  it("auto-matches a unique order, writes order_paid + capi_purchase, deduplicates SHA-256, and deducts stock once", async () => {
    const placed = await run(
      place({ source: "web", phone: "99112233", lines: [{ productId, quantity: 2 }] }),
    );

    const text = `Tany 5***${config.khanAccount} dansand ORLOGO:117,000.00MNT orj ULDEGDEL:227,015.88MNT bolloo.Utga:zahialga ${placed.number}`;
    const first = await run(ingestKhanSms({ text }));
    expect(first.status).toBe("matched");

    const duplicate = await run(ingestKhanSms({ text: `${text}\n` }));
    expect(duplicate.status).toBe("duplicate");

    const orderPayments = await query((db) =>
      db.select().from(payments).where(eq(payments.orderId, placed.orderId)),
    );

    expect(orderPayments).toHaveLength(1);
    expect(orderPayments[0]?.amount).toBe(placed.total);

    const messages = await outboxRows();
    expect(messages.map((row) => row.kind).toSorted()).toEqual([
      "capi_purchase",
      "order_paid",
      "wesend_sms",
    ]);

    await run(markShipped(placed.orderId, "mom"));

    expect(await stockOf(productId)).toBe(18);

    const equalTransfer = await run(
      ingestKhanSms({ text: text.replace("227,015.88", "344,015.88") }),
    );

    expect(equalTransfer.status).toBe("unmatched");
  });

  it("attaches SMS to an existing manual transfer without double-counting", async () => {
    const placed = await run(place({ phone: "88112233" }));

    const manual = await run(
      recordPayment({ orderId: placed.orderId, amount: 62000, method: "transfer" }, "mom"),
    );

    const text = `Tany 5***${config.khanAccount} dansand ORLOGO:62,000.00MNT orj ULDEGDEL:227,015.88MNT bolloo.Utga:${placed.number}`;
    const matched = await run(ingestKhanSms({ text, happenedAt: FIXED_ISO }));

    expect(matched).toMatchObject({
      status: "matched",
      attachedToManual: true,
      paymentId: manual.paymentId,
    });

    const orderPayments = await query((db) =>
      db.select().from(payments).where(eq(payments.orderId, placed.orderId)),
    );

    expect(orderPayments).toHaveLength(1);
    expect(orderPayments[0]?.providerRef?.startsWith("khan:")).toBe(true);
  });

  it("queues ambiguous matches as unmatched and supports manual assignKhanCredit", async () => {
    const orderA = await run(place({ phone: "99000011" }));

    await run(place({ phone: "99000022" }));

    const text = `Tany 5***${config.khanAccount} dansand ORLOGO:62,000.00MNT orj ULDEGDEL:227,015.88MNT bolloo.Utga:amjilt`;
    const result = await run(ingestKhanSms({ text, happenedAt: FIXED_ISO }));
    expect(result.status).toBe("unmatched");

    const messages = await outboxRows();
    expect(messages.some((row) => row.kind === "unmatched_transfer")).toBe(true);

    const [credit] = await query((db) => db.select().from(khanBankCredits));

    const assigned = await run(assignKhanCredit(credit.id, orderA.orderId, "mom"));
    expect(assigned.attachedToManual).toBe(false);

    expect(await failureOf(assignKhanCredit(credit.id, orderA.orderId, "mom"))).toBeDefined();
  });

  it("requires a token and backs a partial manual transfer with an earlier SMS", async () => {
    const order = await run(place({ deliveryFee: 0 }));

    const bare = await run(
      ingestKhanSms({
        text: `Tany 5***${config.khanAccount} dansand ORLOGO:${order.total}.00MNT orj ULDEGDEL:227,015.88MNT bolloo.Utga:thanks`,
      }),
    );

    expect(bare.status).toBe("unmatched");
    const text = `Tany 5***${config.khanAccount} dansand ORLOGO:500.00MNT orj ULDEGDEL:227,515.88MNT bolloo.Utga:#${order.number}`;
    const partial = await run(ingestKhanSms({ text }));
    expect(partial.status).toBe("unmatched");

    const paid = await run(
      recordPayment({ orderId: order.orderId, amount: 500, method: "transfer" }, "mom"),
    );

    const [credit] = await query((db) =>
      db.select().from(khanBankCredits).where(eq(khanBankCredits.rawSms, text)),
    );

    expect(credit.paymentId).toBe(paid.paymentId);
  });

  it("uses the current account and both matching windows from store config", async () => {
    const order = await run(place({ deliveryFee: 0, phone: "99121212" }));

    await query((db) =>
      db
        .update(storeConfig)
        .set({
          smsWindowAfterMinutes: 0,
          smsWindowBeforeDays: 1,
          khanAccount: "MN070005005000001234",
        })
        .where(eq(storeConfig.id, 1)),
    );
    const text = `Tany 5***1234 dansand ORLOGO:${order.total}.00MNT orj ULDEGDEL:227,015.88MNT bolloo.Utga:99121212`;
    const early = await run(ingestKhanSms({ text, happenedAt: "2026-12-21T05:59:59Z" }));

    const late = await run(
      ingestKhanSms({ text: `${text} late`, happenedAt: "2026-12-22T06:00:01Z" }),
    );

    const matched = await run(ingestKhanSms({ text: `${text} now`, happenedAt: FIXED_ISO }));
    await query((db) =>
      db
        .update(storeConfig)
        .set({
          smsWindowAfterMinutes: config.smsWindowAfterMinutes,
          smsWindowBeforeDays: config.smsWindowBeforeDays,
          khanAccount: config.khanAccount,
        })
        .where(eq(storeConfig.id, 1)),
    );
    expect([early.status, late.status, matched.status]).toEqual([
      "unmatched",
      "unmatched",
      "matched",
    ]);
    await run(
      recordPayment({ orderId: order.orderId, amount: order.total, method: "transfer" }, "mom"),
    );
    expect(await query((db) => db.select().from(payments))).toHaveLength(1);
  });

  it("serializes concurrent credits for the last balance", async () => {
    const order = await run(place({ source: "web", deliveryFee: 0 }));

    const credits = await Promise.all(
      ["a", "b"].map((tag) =>
        run(
          ingestKhanSms({
            text: `Tany 5***${config.khanAccount} dansand ORLOGO:${order.total}.00MNT orj ULDEGDEL:227,015.88MNT bolloo.Utga:#${order.number} ${tag}`,
          }),
        ),
      ),
    );

    expect(credits.map((credit) => credit.status).toSorted()).toEqual(["matched", "unmatched"]);
    expect(await query((db) => db.select().from(payments))).toHaveLength(1);
  });

  it("leaves unconfigured sinks unclaimed", async () => {
    await run(
      Effect.all([
        notify("capi_purchase", "purchase"),
        notify("wesend_sms", "sms"),
        notify("restock_waitlist", "waitlist"),
      ]),
    );
    expect(
      await run(
        dispatchOutbox().pipe(Effect.provideService(TelegramPort, { send: () => Effect.void })),
      ),
    ).toEqual({ claimed: 0, sent: 0 });
    const queued = await outboxRows();
    expect(queued).toHaveLength(3);
    expect(
      queued.every((row) => row.claimedUntil === null && row.sentAt === null && row.attempts === 0),
    ).toBe(true);
  });

  const invoicedOrder = async (invoice: string, invoicedAt: string) => {
    const placed = await run(place({ source: "web" }));

    await query((db) =>
      db.insert(schema.qpayInvoices).values({
        id: QPayInvoiceId.make(invoice),
        orderId: placed.orderId,
        amount: placed.total,
        createdAt: utcDate(invoicedAt),
      }),
    );

    return placed;
  };

  const qpayAnswering = (
    paidInvoice: string,
    amount: number,
    downInvoice: string,
    paymentId = `paid-${paidInvoice}`,
  ) => {
    const checked: Array<string> = [];

    const payment = {
      payment_id: paymentId,
      payment_status: "PAID",
      payment_amount: amount,
      payment_currency: "MNT",
    };

    const port = QPayPort.of({
      createInvoice: () => Effect.fail(new QPayUnavailable()),
      checkInvoice: (id) =>
        Effect.sync(() => checked.push(id)).pipe(
          Effect.as({ count: 1, rows: id === paidInvoice ? [payment] : [] }),
          Effect.filterOrFail(
            () => id !== downInvoice,
            () => new QPayUnavailable(),
          ),
        ),
    });

    return { checked, port };
  };

  const statusOf = async (orderId: OrderId) => (await orderOf(orderId)).status;

  it("sweeps an old invoice once an hour, past a failing one, and records its payment", async () => {
    const lost = await invoicedOrder("inv-lost", FIXED_ISO);
    const broken = await invoicedOrder("inv-broken", "2026-12-21T06:00:30.000Z");
    const qpay = qpayAnswering("inv-lost", lost.total, "inv-broken");
    const sweep = sweepQPayInvoices().pipe(Effect.provideService(QPayPort, qpay.port));

    await run(sweep, "2026-12-22T02:30:30.000Z");
    expect(qpay.checked).toEqual([]);

    await run(sweep, "2026-12-22T02:02:30.000Z");
    expect(qpay.checked.toSorted()).toEqual(["inv-broken", "inv-lost"]);
    expect(await statusOf(lost.orderId)).toBe("paid");
    expect(await statusOf(broken.orderId)).toBe("new");

    const again = qpayAnswering("inv-lost", lost.total, "inv-broken", "paid-again");
    const sweepAgain = sweepQPayInvoices().pipe(Effect.provideService(QPayPort, again.port));

    await run(sweepAgain, "2026-12-22T03:02:30.000Z");
    await run(sweepAgain, "2026-12-22T04:02:30.000Z");

    const recorded = await query((db) => db.select().from(payments));
    expect(new Set(recorded.map((payment) => payment.providerRef))).toEqual(
      new Set(["paid-inv-lost", "paid-again"]),
    );
    expect(recorded).toHaveLength(2);

    const alerts = (await outboxRows()).filter((row) =>
      row.idempotencyKey?.startsWith("refund_owed:"),
    );

    expect(alerts.map((row) => row.text)).toEqual([
      `Илүү төлбөр орлоо #${lost.number}: 62,000₮. Буцаах 62,000₮.`,
    ]);
  });

  it("checks qpay before auto-cancel and never cancels on a payment, an outage or a legacy order", async () => {
    const paid = await invoicedOrder("inv-paid", FIXED_ISO);
    const outage = await invoicedOrder("inv-outage", FIXED_ISO);
    const unpaid = await invoicedOrder("inv-unpaid", FIXED_ISO);
    const legacy = await invoicedOrder("inv-legacy", FIXED_ISO);

    await query((db) =>
      db.update(orders).set({ legacyId: 4242 }).where(eq(orders.id, legacy.orderId)),
    );

    const qpay = qpayAnswering("inv-paid", paid.total, "inv-outage");

    const oneDayLater = "2026-12-22T06:00:00.000Z";

    const cancelAfter = async (autoCancelPrepayHours: number) => {
      await query((db) => db.update(storeConfig).set({ autoCancelPrepayHours }));
      await run(
        cancelExpiredPrepayOrders().pipe(Effect.provideService(QPayPort, qpay.port)),
        oneDayLater,
      );
    };

    await cancelAfter(25);
    expect(qpay.checked).toEqual([]);
    expect(await statusOf(unpaid.orderId)).toBe("new");

    await cancelAfter(24);
    expect(await statusOf(paid.orderId)).toBe("paid");
    expect(await statusOf(outage.orderId)).toBe("new");
    expect(await statusOf(unpaid.orderId)).toBe("cancelled");
    expect(await statusOf(legacy.orderId)).toBe("new");

    const matchable = (time: string) =>
      run(
        listOrders({ queue: "owing" }).pipe(
          Effect.map((owing) => owing.some((order) => order.id === unpaid.orderId)),
        ),
        time,
      );

    const reopenable = async () => (await run(getOrder(unpaid.orderId))).reopenable;

    expect(await matchable("2027-01-05T05:00:00.000Z")).toBe(true);
    expect(await matchable("2027-01-05T07:00:00.000Z")).toBe(false);
    expect(await reopenable()).toBe(false);

    const reopen = reopenOrder(unpaid.orderId, "owner");
    const notReopenable = new WrongOrderStatus({ orderId: unpaid.orderId, status: "cancelled" });
    expect(await failureOf(reopen)).toEqual(notReopenable);

    const late = qpayAnswering("inv-unpaid", unpaid.total, "inv-outage");

    await run(
      sweepQPayInvoices().pipe(Effect.provideService(QPayPort, late.port)),
      "2026-12-22T07:00:00.000Z",
    );
    expect(await statusOf(unpaid.orderId)).toBe("cancelled");

    const alerts = (await outboxRows()).filter((row) =>
      row.idempotencyKey?.startsWith("refund_owed:"),
    );

    expect(alerts.map((row) => row.text)).toEqual([
      `Цуцалсан захиалгад төлбөр орлоо #${unpaid.number}: 62,000₮. Мөнгийг буцаах эсвэл захиалгыг сэргээнэ үү.`,
    ]);

    expect(await reopenable()).toBe(true);

    await query((db) => db.update(products).set({ stock: 0 }).where(eq(products.id, productId)));
    expect(await failureOf(reopen)).toEqual(new ProductUnavailable({ productId }));
    expect(await statusOf(unpaid.orderId)).toBe("cancelled");

    await query((db) => db.update(products).set({ stock: 5 }).where(eq(products.id, productId)));

    const reopened = await Promise.all([1, 2].map(() => runExit(reopen)));
    expect(reopened.filter(Exit.isSuccess)).toHaveLength(1);
    expect(await statusOf(unpaid.orderId)).toBe("paid");
    expect(await stockOf(productId)).toBe(4);

    await run(cancelOrder(unpaid.orderId, "owner"), "2026-12-22T08:00:00.000Z");
    expect(await failureOf(reopen)).toEqual(notReopenable);
    expect(await reopenable()).toBe(false);
    expect(await matchable("2026-12-22T09:00:00.000Z")).toBe(false);
    expect(await stockOf(productId)).toBe(5);
  });

  it("holds the auto-cancel while a short transfer names the order or its phone", async () => {
    const byNumber = await run(place({ source: "web" }));
    const byPhone = await run(place({ source: "web", phone: "99445588" }));
    const silent = await run(place({ source: "web", phone: "99445599" }));

    for (const note of [byNumber.number, "99445588"]) {
      const text = `Tany 5***${config.khanAccount} dansand ORLOGO:61,000.00MNT orj ULDEGDEL:227,015.88MNT bolloo.Utga:${note}`;
      expect((await run(ingestKhanSms({ text }))).status).toBe("unmatched");
    }

    await query((db) => db.update(storeConfig).set({ autoCancelPrepayHours: 24 }));
    await run(
      cancelExpiredPrepayOrders().pipe(
        Effect.provideService(QPayPort, qpayAnswering("", 0, "").port),
      ),
      "2026-12-22T06:00:00.000Z",
    );

    expect([
      await statusOf(byNumber.orderId),
      await statusOf(byPhone.orderId),
      await statusOf(silent.orderId),
    ]).toEqual(["new", "new", "cancelled"]);

    const [credit] = await query((db) =>
      db.select().from(khanBankCredits).where(eq(khanBankCredits.description, "99445588")),
    );

    await run(assignKhanCredit(credit.id, silent.orderId, "owner"));
    expect(await run(reopenOrder(silent.orderId, "owner"))).toEqual({ status: "new" });
    expect(await stockOf(productId)).toBe(20);
    await run(recordPayment({ orderId: silent.orderId, amount: 1000, method: "cash" }, "mom"));
    expect(await statusOf(silent.orderId)).toBe("paid");
    expect(await stockOf(productId)).toBe(19);
  });

  it("keeps messages unsent without provider keys and drops stale customer SMS", async () => {
    const unconfigured = Layer.mergeAll(
      telegramLayer({ token: Redacted.make("token"), chatId: "1", enabled: false }),
      wesendLayer({ apiKey: Redacted.make("") }),
      metaCapiLayer({ pixelId: "", accessToken: Redacted.make("") }),
    );

    await run(
      Effect.all([
        notify("order_dispatched", "sms", { payload: { phone: "99112233" } }),
        notify("capi_purchase", "purchase", { payload: { value: 1, currency: "MNT" } }),
        notify("iphone_heartbeat_alert", "alert"),
      ]),
    );

    expect((await dispatchWith(unconfigured)).claimed).toBe(0);

    const sent: Array<string> = [];

    const configured = Layer.mergeAll(
      Layer.succeed(TelegramPort, { send: (text) => Effect.sync(() => sent.push(text)) }),
      Layer.succeed(WeSendPort, { sendSms: (row) => Effect.sync(() => sent.push(row.kind)) }),
      Layer.succeed(MetaCapiPort, {
        sendPurchase: (row) => Effect.sync(() => sent.push(row.createdAt.toISOString())),
      }),
    );

    await dispatchWith(configured, "2026-12-23T06:00:00.000Z");
    expect(sent).toEqual([FIXED_ISO]);
  });

  it("sends a new message before ten that keep failing", async () => {
    const sent: Array<string> = [];

    const ports = Layer.mergeAll(
      Layer.succeed(TelegramPort, { send: (text) => Effect.sync(() => sent.push(text)) }),
      Layer.succeed(WeSendPort, { sendSms: () => Effect.fail(new WeSendUnavailable({})) }),
    );

    await run(
      Effect.forEach(Array.from({ length: 10 }), () =>
        notify("order_dispatched", "sms", { payload: { phone: "99112233" } }),
      ),
    );
    await dispatchWith(ports);
    await run(notify("order_paid", "new"), "2026-12-21T06:04:00.000Z");
    await dispatchWith(ports, "2026-12-21T06:05:00.000Z");

    expect(sent).toEqual(["new"]);
  });

  it("ignores SMS targeting a different bank account", async () => {
    const text =
      "Tany 5***4145 dansand ORLOGO:227,000.00MNT orj ULDEGDEL:227,015.88MNT bolloo.Utga:88489496";

    const result = await run(ingestKhanSms({ text }));
    expect(result).toEqual({ status: "ignored", reason: "wrong_account" });
    expect(await outboxRows()).toHaveLength(0);
  });

  it("alerts once on a credit it can't read and stays quiet on debits", async () => {
    const debit = await run(
      ingestKhanSms({ text: "Tany 5***7435 dansnaas ZARLAGA:50,000.00MNT Utga:orlogo" }),
    );

    const other = await run(ingestKhanSms({ text: "Random bank notification" }));

    expect([debit, other]).toEqual([
      { status: "ignored", reason: "not_a_credit" },
      { status: "ignored", reason: "not_a_credit" },
    ]);
    expect(await outboxRows()).toHaveLength(0);

    const changedFormat = ingestKhanSms({ text: "Dans: 7435 ORLOGO 62,000 Utga: 99112233" });
    const unparsed = [await run(changedFormat), await run(changedFormat)];

    const fractional = await run(
      ingestKhanSms({
        text: `Tany 5***${config.khanAccount} dansand ORLOGO:12.67MNT orj ULDEGDEL:227,015.88MNT bolloo.Utga:huu`,
      }),
    );

    expect([...unparsed, fractional]).toEqual([
      { status: "unreadable", reason: "unparsed_format" },
      { status: "unreadable", reason: "unparsed_format" },
      { status: "unreadable", reason: "fractional_credit" },
    ]);
    expect((await outboxRows()).map((row) => row.kind)).toEqual([
      "unmatched_transfer",
      "unmatched_transfer",
    ]);
  });

  it("reads the Shortcut's body and keeps a credit whose time is unreadable", async () => {
    const statuses = await Promise.all(
      ["21 honog", 1_766_000_000, undefined].map(async (happenedAt, index) => {
        const order = await run(place({}));
        const text = `Tany 5***${config.khanAccount} dansand ORLOGO:62,000.00MNT orj ULDEGDEL:${index}00,000.00MNT bolloo.Utga:${order.number}`;

        const credit = await run(
          Schema.decodeUnknownEffect(KhanSmsIncoming)({ text, happenedAt }).pipe(
            Effect.flatMap(ingestKhanSms),
          ),
        );

        return credit.status;
      }),
    );

    expect(statuses).toEqual(["matched", "matched", "matched"]);

    const credits = await query((db) => db.select().from(khanBankCredits));
    const received = utcDate(FIXED_ISO);
    expect(credits.map((credit) => credit.happenedAt)).toEqual([received, received, received]);
  });

  it("matches a repeat buyer's phone only when one open order fits the amount", async () => {
    const phone = "99445577";
    const settled = await run(place({ phone }));
    await run(recordPayment({ orderId: settled.orderId, amount: 62_000, method: "cash" }, "mom"));
    await run(markShipped(settled.orderId, "mom"));

    const larger = await run(place({ phone, lines: [{ productId, quantity: 2 }] }));
    const fitting = await run(place({ phone }));
    const text = `Tany 5***${config.khanAccount} dansand ORLOGO:62,000.00MNT orj ULDEGDEL:227,015.88MNT bolloo.Utga:${phone}`;

    expect(await run(ingestKhanSms({ text }))).toMatchObject({
      status: "matched",
      orderId: fitting.orderId,
    });
    expect(await statusOf(larger.orderId)).toBe("new");

    await run(place({ phone }));
    await run(place({ phone }));

    const ambiguous = await run(ingestKhanSms({ text: text.replace("227,015.88", "289,015.88") }));

    expect(ambiguous.status).toBe("unmatched");
  });

  it("saves a retried manual payment once and backs equal halves one SMS at a time", async () => {
    const order = await run(place({}));

    const half = {
      paymentId: PaymentId.make("01940000-5000-7123-8000-000000000001"),
      orderId: order.orderId,
      amount: 31_000,
      method: "transfer" as const,
    };

    const attempts = await Promise.all([1, 2].map(() => run(recordPayment(half, "mom"))));
    expect(attempts.map((attempt) => attempt.paymentId)).toEqual([half.paymentId, half.paymentId]);
    expect(await query((db) => db.select().from(payments))).toHaveLength(1);
    expect(await failureOf(recordPayment({ ...half, amount: 62_000 }, "mom"))).toEqual(
      new PaymentConflict({ providerRef: half.paymentId }),
    );

    await run(recordPayment({ ...half, paymentId: undefined }, "mom"));
    expect(await statusOf(order.orderId)).toBe("paid");

    for (const balance of ["100,000.00", "131,000.00"]) {
      const text = `Tany 5***${config.khanAccount} dansand ORLOGO:31,000.00MNT orj ULDEGDEL:${balance}MNT bolloo.Utga:${order.number}`;
      expect(await run(ingestKhanSms({ text }))).toMatchObject({
        status: "matched",
        attachedToManual: true,
      });
    }

    const recorded = await query((db) => db.select().from(payments));
    expect(new Set(recorded.map((payment) => payment.providerRef)).size).toBe(2);
  });

  it("alerts on iPhone heartbeat silence >2h only during UB 09:00-22:00", async () => {
    await run(
      recordDeviceHeartbeat("khan-sms-iphone", { batteryPct: 80 }),
      "2026-12-20T16:00:00.000Z",
    );
    const night = await run(checkIphoneHeartbeat(), FIXED_NIGHT_ISO);
    expect(night).toEqual({ alerted: false, reason: "outside_hours" });

    await run(
      recordDeviceHeartbeat("khan-sms-iphone", { batteryPct: 80 }),
      "2026-12-21T05:00:00.000Z",
    );
    const healthy = await run(checkIphoneHeartbeat(), FIXED_ISO);
    expect(healthy).toEqual({ alerted: false, reason: "healthy" });

    await run(
      recordDeviceHeartbeat("khan-sms-iphone", { batteryPct: 50 }),
      "2026-12-21T03:00:00.000Z",
    );
    const alert = await run(checkIphoneHeartbeat(), FIXED_ISO);
    expect(alert).toEqual({ alerted: true });

    const messages = await outboxRows();
    expect(messages.some((row) => row.kind === "iphone_heartbeat_alert")).toBe(true);
  });

  it("routes outbox rows to Telegram, MetaCapiPort, and WeSendPort by kind", async () => {
    const telegramSent: Array<string> = [];
    const capiSent: Array<string> = [];
    const smsSent: Array<string> = [];

    await run(
      Effect.all([
        notify("order_paid", "paid msg"),
        notify("capi_purchase", "capi msg", {
          idempotencyKey: "capi_test_1",
          payload: { value: 62000, currency: "MNT" },
        }),
        notify("wesend_sms", "sms msg", { idempotencyKey: "sms_test_1" }),
      ]),
    );

    const dispatched = await dispatchWith(
      Layer.mergeAll(
        Layer.succeed(TelegramPort, {
          send: (text) => Effect.sync(() => telegramSent.push(text)),
        }),
        Layer.succeed(MetaCapiPort, {
          sendPurchase: (row) => Effect.sync(() => capiSent.push(row.text)),
        }),
        Layer.succeed(WeSendPort, { sendSms: (row) => Effect.sync(() => smsSent.push(row.text)) }),
      ),
    );

    expect(dispatched).toEqual({ claimed: 3, sent: 3 });
    expect(telegramSent).toEqual(["paid msg"]);
    expect(capiSent).toEqual(["capi msg"]);
    expect(smsSent).toEqual(["sms msg"]);
  });
});
