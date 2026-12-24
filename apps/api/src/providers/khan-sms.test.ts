import {
  BrandId,
  CategoryId,
  type OrderId,
  ProductId,
  QPayInvoiceId,
  QPayUnavailable,
  WeSendUnavailable,
} from "@amerik/contracts";
import { Database, notify, schema } from "@amerik/db";
import { testDatabase } from "@amerik/db/testing";
import { eq } from "drizzle-orm";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Scope from "effect/Scope";
import * as TestClock from "effect/testing/TestClock";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";

import {
  assignKhanCredit,
  checkIphoneHeartbeat,
  ingestKhanSms,
  recordDeviceHeartbeat,
} from "./khan-sms.ts";
import { markShipped, placeOrder, recordPayment } from "../domain/orders.ts";
import { cancelExpiredPrepayOrders } from "../domain/unpaid-orders.ts";
import { dispatchOutbox, metaCapiLayer, wesendLayer } from "./outbox.ts";
import { sweepQPayInvoices } from "./qpay.ts";
import { MetaCapiPort, QPayPort, TelegramPort, WeSendPort } from "@amerik/core";
import * as Redacted from "effect/Redacted";

const { brands, categories, orderLines, orders, outbox, payments, products } = schema;

const { deviceHeartbeats, khanBankCredits } = schema;

const FIXED_ISO = "2026-12-21T06:00:00.000Z";

const FIXED_NIGHT_ISO = "2026-12-20T19:00:00.000Z";

describe("khan-sms, heartbeat, outbox dispatcher, and v2.2 order rules", () => {
  let scope: Scope.Closeable;
  let db: typeof Database.Service;
  let brandId: BrandId;
  let categoryId: CategoryId;
  let productId: ProductId;
  let config: typeof schema.storeConfig.$inferSelect;

  const run = <A, E>(
    effect: Effect.Effect<A, E, Database>,
    isoTime: string = FIXED_ISO,
  ): Promise<A> =>
    Effect.runPromise(
      Effect.gen(function* runAt() {
        yield* TestClock.setTime(DateTime.toEpochMillis(DateTime.makeUnsafe(isoTime)));

        return yield* effect;
      }).pipe(Effect.provide(Layer.mergeAll(Layer.succeed(Database, db), TestClock.layer()))),
    );

  const runExit = <A, E>(
    effect: Effect.Effect<A, E, Database>,
    isoTime: string = FIXED_ISO,
  ): Promise<Exit.Exit<A, E>> =>
    Effect.runPromiseExit(
      Effect.gen(function* runAt() {
        yield* TestClock.setTime(DateTime.toEpochMillis(DateTime.makeUnsafe(isoTime)));

        return yield* effect;
      }).pipe(Effect.provide(Layer.mergeAll(Layer.succeed(Database, db), TestClock.layer()))),
    );

  const dispatchWith = (ports: Layer.Layer<TelegramPort>, isoTime: string = FIXED_ISO) =>
    Effect.runPromise(
      Effect.gen(function* runDispatch() {
        yield* TestClock.setTime(DateTime.toEpochMillis(DateTime.makeUnsafe(isoTime)));

        return yield* dispatchOutbox();
      }).pipe(
        Effect.provide(Layer.mergeAll(Layer.succeed(Database, db), TestClock.layer(), ports)),
      ),
    );

  beforeAll(async () => {
    scope = await Effect.runPromise(Scope.make());
    const context = await Effect.runPromise(Layer.buildWithScope(testDatabase, scope));
    db = Context.get(context, Database);
    [config] = await Effect.runPromise(db.select().from(schema.storeConfig));

    brandId = BrandId.make("01940000-1000-7123-8000-000000000001");
    categoryId = CategoryId.make("01940000-1000-7123-8000-000000000002");
    productId = ProductId.make("01940000-1000-7123-8000-000000000003");
    const createdAt = DateTime.toDateUtc(DateTime.makeUnsafe(FIXED_ISO));

    await Effect.runPromise(
      db.insert(brands).values({
        id: brandId,
        name: "Khan Test Brand",
        slug: "khan-test-brand",
        createdAt,
      }),
    );

    await Effect.runPromise(
      db.insert(categories).values({
        id: categoryId,
        name: "Khan Test Category",
        slug: "khan-test-category",
        position: 1,
        createdAt,
      }),
    );

    await Effect.runPromise(
      db.insert(products).values({
        id: productId,
        brandId,
        categoryId,
        line: "Omega-3",
        count: 90,
        form: "softgel",
        name: "Omega-3 90",
        nameMn: "Омега-3 90",
        slug: "khan-omega-3-90",
        price: 55000,
        stock: 20,
        cost: 28000,
        createdAt,
      }),
    );
  });

  beforeEach(async () => {
    await Effect.runPromise(db.delete(khanBankCredits));
    await Effect.runPromise(db.delete(deviceHeartbeats));
    await Effect.runPromise(db.delete(outbox));
    await Effect.runPromise(db.delete(payments));
    await Effect.runPromise(db.delete(schema.orderEvents));
    await Effect.runPromise(db.delete(orderLines));
    await Effect.runPromise(db.delete(schema.qpayInvoices));
    await Effect.runPromise(db.delete(schema.stockMoves));
    await Effect.runPromise(db.delete(orders));
    await Effect.runPromise(
      db.update(products).set({ stock: 20 }).where(eq(products.id, productId)),
    );
  });

  afterAll(async () => {
    await Effect.runPromise(Scope.close(scope, Exit.void));
  });

  it("enforces v2.2 order source/COD rules and silences unpaid web notifications", async () => {
    const webCodExit = await runExit(
      placeOrder(
        {
          source: "web",
          terms: "cod",
          fulfillment: "courier",
          deliveryFee: config.deliveryFee,
          lines: [{ productId, quantity: 1 }],
        },
        "store",
      ),
    );

    expect(Exit.isFailure(webCodExit)).toBe(true);

    const webPrepay = await run(
      placeOrder(
        {
          source: "web",
          terms: "prepay",
          fulfillment: "courier",
          deliveryFee: config.deliveryFee,
          lines: [{ productId, quantity: 1 }],
        },
        "store",
      ),
    );

    expect(webPrepay.total).toBe(62000);

    const webOutbox = await Effect.runPromise(db.select().from(outbox));
    expect(webOutbox).toHaveLength(0);

    const botCod = await run(
      placeOrder(
        {
          source: "messenger_bot",
          terms: "cod",
          fulfillment: "courier",
          deliveryFee: config.deliveryFee,
          lines: [{ productId, quantity: 1 }],
        },
        "bot",
      ),
    );

    expect(botCod.total).toBe(62000);

    const botOutbox = await Effect.runPromise(db.select().from(outbox));
    expect(botOutbox).toHaveLength(1);
    expect(botOutbox[0]?.kind).toBe("order_placed");
  });

  it("auto-matches a unique order, writes order_paid + capi_purchase, deduplicates SHA-256, and deducts stock once", async () => {
    const placed = await run(
      placeOrder(
        {
          source: "web",
          terms: "prepay",
          fulfillment: "courier",
          deliveryFee: config.deliveryFee,
          phone: "99112233",
          lines: [{ productId, quantity: 2 }],
        },
        "store",
      ),
    );

    const adMatch = { ipAddress: "203.0.113.7", userAgent: "Safari", fbp: "fb.1.1.2" };
    await Effect.runPromise(db.update(orders).set({ adMatch }));

    const rawSms = `Dans: 500300${config.khanAccount} Orlogo: +117,000.00 Utga: zahialga ${placed.number}`;
    const first = await run(ingestKhanSms({ rawSms, happenedAt: FIXED_ISO }));
    expect(first.status).toBe("matched");

    const duplicate = await run(ingestKhanSms({ rawSms, happenedAt: FIXED_ISO }));
    expect(duplicate.status).toBe("duplicate");

    const orderPayments = await Effect.runPromise(
      db.select().from(payments).where(eq(payments.orderId, placed.orderId)),
    );

    expect(orderPayments).toHaveLength(1);
    expect(orderPayments[0]?.amount).toBe(placed.total);

    const outboxRows = await Effect.runPromise(db.select().from(outbox));
    const kinds = outboxRows.map((row) => row.kind).toSorted();
    expect(kinds).toEqual(["capi_purchase", "order_paid", "wesend_sms"]);
    expect(outboxRows.map((row) => row.payload)).toContainEqual(
      expect.objectContaining({ adMatch }),
    );

    await run(markShipped(placed.orderId, "mom"));

    const [product] = await Effect.runPromise(
      db.select({ stock: products.stock }).from(products).where(eq(products.id, productId)),
    );

    expect(product?.stock).toBe(18);
  });

  it("attaches SMS to an existing manual transfer without double-counting", async () => {
    const placed = await run(
      placeOrder(
        {
          source: "phone",
          terms: "prepay",
          fulfillment: "courier",
          deliveryFee: config.deliveryFee,
          phone: "88112233",
          lines: [{ productId, quantity: 1 }],
        },
        "mom",
      ),
    );

    const manual = await run(
      recordPayment({ orderId: placed.orderId, amount: 62000, method: "transfer" }, "mom"),
    );

    const rawSms = `Dans: 500300${config.khanAccount} Orlogo: 62,000 Utga: ${placed.number}`;
    const matched = await run(ingestKhanSms({ rawSms, happenedAt: FIXED_ISO }));

    expect(matched).toMatchObject({
      status: "matched",
      attachedToManual: true,
      paymentId: manual.paymentId,
    });

    const orderPayments = await Effect.runPromise(
      db.select().from(payments).where(eq(payments.orderId, placed.orderId)),
    );

    expect(orderPayments).toHaveLength(1);
    expect(orderPayments[0]?.providerRef?.startsWith("khan:")).toBe(true);
  });

  it("queues ambiguous matches as unmatched and supports manual assignKhanCredit", async () => {
    const orderA = await run(
      placeOrder(
        {
          source: "phone",
          terms: "prepay",
          fulfillment: "courier",
          deliveryFee: config.deliveryFee,
          phone: "99000011",
          lines: [{ productId, quantity: 1 }],
        },
        "mom",
      ),
    );

    await run(
      placeOrder(
        {
          source: "phone",
          terms: "prepay",
          fulfillment: "courier",
          deliveryFee: config.deliveryFee,
          phone: "99000022",
          lines: [{ productId, quantity: 1 }],
        },
        "mom",
      ),
    );

    const rawSms = `Dans: 500300${config.khanAccount} Orlogo: 62,000 Utga: amjilt`;
    const result = await run(ingestKhanSms({ rawSms, happenedAt: FIXED_ISO }));
    expect(result.status).toBe("unmatched");

    const outboxRows = await Effect.runPromise(db.select().from(outbox));
    expect(outboxRows.some((row) => row.kind === "unmatched_transfer")).toBe(true);

    const [credit] = await Effect.runPromise(db.select().from(khanBankCredits));

    const assigned = await run(assignKhanCredit(credit.id, orderA.orderId, "mom"));
    expect(assigned.attachedToManual).toBe(false);

    const doubleAssign = await runExit(assignKhanCredit(credit.id, orderA.orderId, "mom"));
    expect(Exit.isFailure(doubleAssign)).toBe(true);
  });

  it("requires a token and backs a partial manual transfer with an earlier SMS", async () => {
    const order = await run(
      placeOrder(
        {
          source: "phone",
          terms: "prepay",
          fulfillment: "courier",
          deliveryFee: 0,
          lines: [{ productId, quantity: 1 }],
        },
        "mom",
      ),
    );

    const bare = await run(
      ingestKhanSms({ rawSms: `Dans: ${config.khanAccount} Orlogo: ${order.total} Utga: thanks` }),
    );

    expect(bare.status).toBe("unmatched");
    const rawSms = `Dans: ${config.khanAccount} Orlogo: 500 Utga: #${order.number}`;
    const partial = await run(ingestKhanSms({ rawSms }));
    expect(partial.status).toBe("unmatched");

    const paid = await run(
      recordPayment({ orderId: order.orderId, amount: 500, method: "transfer" }, "mom"),
    );

    const [credit] = await Effect.runPromise(
      db.select().from(khanBankCredits).where(eq(khanBankCredits.rawSms, rawSms)),
    );

    expect(credit.paymentId).toBe(paid.paymentId);
  });

  it("uses the current account and both matching windows from store config", async () => {
    const order = await run(
      placeOrder(
        {
          source: "phone",
          terms: "prepay",
          fulfillment: "courier",
          deliveryFee: 0,
          phone: "99121212",
          lines: [{ productId, quantity: 1 }],
        },
        "mom",
      ),
    );

    const { storeConfig } = schema;
    await run(
      db
        .update(storeConfig)
        .set({ smsWindowAfterMinutes: 0, smsWindowBeforeDays: 1, khanAccount: "1234" })
        .where(eq(storeConfig.id, 1)),
    );
    const raw = `Dans: 1234 Orlogo: ${order.total} Utga: 99121212`;
    const early = await run(ingestKhanSms({ rawSms: raw, happenedAt: "2026-12-21T05:59:59Z" }));

    const late = await run(
      ingestKhanSms({ rawSms: raw + " late", happenedAt: "2026-12-22T06:00:01Z" }),
    );

    const matched = await run(ingestKhanSms({ rawSms: raw + " now", happenedAt: FIXED_ISO }));
    await run(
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
    expect(await run(db.select().from(payments))).toHaveLength(1);
  });

  it("serializes concurrent credits for the last balance", async () => {
    const order = await run(
      placeOrder(
        {
          source: "web",
          terms: "prepay",
          fulfillment: "courier",
          deliveryFee: 0,
          lines: [{ productId, quantity: 1 }],
        },
        "store",
      ),
    );

    const credits = await Promise.all(
      ["a", "b"].map((tag) =>
        run(
          ingestKhanSms({
            rawSms: `Dans: ${config.khanAccount} Orlogo: ${order.total} Utga: #${order.number} ${tag}`,
          }),
        ),
      ),
    );

    expect(credits.map((credit) => credit.status).toSorted()).toEqual(["matched", "unmatched"]);
    expect(await Effect.runPromise(db.select().from(payments))).toHaveLength(1);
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
    const queued = await Effect.runPromise(db.select().from(outbox));
    expect(queued).toHaveLength(3);
    expect(
      queued.every((row) => row.claimedUntil === null && row.sentAt === null && row.attempts === 0),
    ).toBe(true);
  });

  const invoicedOrder = async (invoice: string, invoicedAt: string) => {
    const placed = await run(
      placeOrder(
        {
          source: "web",
          terms: "prepay",
          fulfillment: "courier",
          deliveryFee: config.deliveryFee,
          lines: [{ productId, quantity: 1 }],
        },
        "store",
      ),
    );

    await Effect.runPromise(
      db.insert(schema.qpayInvoices).values({
        id: QPayInvoiceId.make(invoice),
        orderId: placed.orderId,
        amount: placed.total,
        createdAt: DateTime.toDateUtc(DateTime.makeUnsafe(invoicedAt)),
      }),
    );

    return placed;
  };

  const qpayAnswering = (paidInvoice: string, amount: number, downInvoice: string) => {
    const checked: Array<string> = [];

    const payment = {
      payment_id: `paid-${paidInvoice}`,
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

  const statusOf = async (orderId: OrderId) => {
    const [row] = await Effect.runPromise(db.select().from(orders).where(eq(orders.id, orderId)));

    return row?.status;
  };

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
  });

  it("checks qpay before auto-cancel and never cancels on a payment, an outage or a legacy order", async () => {
    const paid = await invoicedOrder("inv-paid", FIXED_ISO);
    const outage = await invoicedOrder("inv-outage", FIXED_ISO);
    const unpaid = await invoicedOrder("inv-unpaid", FIXED_ISO);
    const legacy = await invoicedOrder("inv-legacy", FIXED_ISO);

    await Effect.runPromise(
      db.update(orders).set({ legacyId: 4242 }).where(eq(orders.id, legacy.orderId)),
    );

    const qpay = qpayAnswering("inv-paid", paid.total, "inv-outage");

    await run(
      cancelExpiredPrepayOrders().pipe(Effect.provideService(QPayPort, qpay.port)),
      "2026-12-24T06:00:00.000Z",
    );

    expect(await statusOf(paid.orderId)).toBe("paid");
    expect(await statusOf(outage.orderId)).toBe("new");
    expect(await statusOf(unpaid.orderId)).toBe("cancelled");
    expect(await statusOf(legacy.orderId)).toBe("new");
  });

  it("keeps messages unsent without provider keys and drops stale customer SMS", async () => {
    const unconfigured = Layer.mergeAll(
      Layer.succeed(TelegramPort, { send: () => Effect.void }),
      wesendLayer({ apiKey: Redacted.make("") }),
      metaCapiLayer({ pixelId: "1", apiKey: Redacted.make("") }, "https://beta.amerikvitamin.mn"),
    );

    await run(
      Effect.all([
        notify("order_dispatched", "sms", { payload: { phone: "99112233" } }),
        notify("capi_purchase", "purchase", { payload: { value: 1, currency: "MNT" } }),
      ]),
    );

    expect((await dispatchWith(unconfigured)).claimed).toBe(0);

    const sent: Array<string> = [];

    const configured = Layer.mergeAll(
      Layer.succeed(TelegramPort, { send: () => Effect.void }),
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
    const rawSms = "Dans: 5003004145 Orlogo: 62,000 Utga: 10001";
    const result = await run(ingestKhanSms({ rawSms, happenedAt: FIXED_ISO }));
    expect(result).toEqual({ status: "ignored", reason: "wrong_account" });
  });

  it("classifies ignored unparsed SMS reasons cleanly", async () => {
    const debit = await run(
      ingestKhanSms({ rawSms: "Dans: 7435 Zarlaga: -50,000 Utga: fee", happenedAt: FIXED_ISO }),
    );

    const fractional = await run(
      ingestKhanSms({ rawSms: "Dans: 7435 Orlogo: 12,345.67 Utga: test", happenedAt: FIXED_ISO }),
    );

    const missingAmount = await run(
      ingestKhanSms({ rawSms: "Dans: 7435 Utga: hello", happenedAt: FIXED_ISO }),
    );

    const unparsed = await run(
      ingestKhanSms({ rawSms: "Random bank notification", happenedAt: FIXED_ISO }),
    );

    expect([debit, fractional, missingAmount, unparsed]).toEqual([
      { status: "ignored", reason: "outgoing_debit" },
      { status: "ignored", reason: "fractional_credit" },
      { status: "ignored", reason: "missing_amount" },
      { status: "ignored", reason: "unparsed_format" },
    ]);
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

    const outboxRows = await Effect.runPromise(db.select().from(outbox));
    expect(outboxRows.some((row) => row.kind === "iphone_heartbeat_alert")).toBe(true);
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
