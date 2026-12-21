import { BrandId, CategoryId, ProductId } from "@amerik/contracts";
import { Database, notify, schema, schemaV22 } from "@amerik/db";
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
import { markShipped, placeOrder, recordPayment } from "./orders.ts";
import { dispatchOutbox, MetaCapiSink, Telegram, WeSendSink } from "./outbox.ts";

const { brands, categories, orderLines, orders, outbox, payments, products } = schema;

const { deviceHeartbeats, khanBankCredits } = schemaV22;

const FIXED_ISO = "2026-12-21T06:00:00.000Z"; // 14:00 UB (UTC+8)

const FIXED_NIGHT_ISO = "2026-12-20T19:00:00.000Z"; // 03:00 UB (UTC+8)

describe("khan-sms, heartbeat, outbox dispatcher, and v2.2 order rules", () => {
  let scope: Scope.Closeable;
  let db: typeof Database.Service;
  let brandId: BrandId;
  let categoryId: CategoryId;
  let productId: ProductId;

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

  beforeAll(async () => {
    scope = await Effect.runPromise(Scope.make());
    const context = await Effect.runPromise(Layer.buildWithScope(testDatabase, scope));
    db = Context.get(context, Database);

    brandId = BrandId.make("01940000-1000-7000-8000-000000000001");
    categoryId = CategoryId.make("01940000-1000-7000-8000-000000000002");
    productId = ProductId.make("01940000-1000-7000-8000-000000000003");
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
          deliveryFee: 7000,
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
          deliveryFee: 7000,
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
          deliveryFee: 7000,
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
          deliveryFee: 7000,
          phone: "99112233",
          lines: [{ productId, quantity: 2 }],
        },
        "store",
      ),
    );

    const rawSms = `Dans: 5003007435 Orlogo: +117,000.00 Utga: zahialga ${placed.number}`;
    const first = await run(ingestKhanSms({ rawSms, happenedAt: FIXED_ISO }));
    expect(first.status).toBe("matched");

    const duplicate = await run(ingestKhanSms({ rawSms, happenedAt: FIXED_ISO }));
    expect(duplicate.status).toBe("duplicate");

    const orderPayments = await Effect.runPromise(
      db.select().from(payments).where(eq(payments.orderId, placed.orderId)),
    );

    expect(orderPayments).toHaveLength(1);
    expect(orderPayments[0]?.amount).toBe(117000);

    const outboxRows = await Effect.runPromise(db.select().from(outbox));
    expect(outboxRows.map((row) => row.kind).toSorted()).toEqual(["capi_purchase", "order_paid"]);

    // Shipping after paid must NOT deduct stock a second time.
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
          deliveryFee: 7000,
          phone: "88112233",
          lines: [{ productId, quantity: 1 }],
        },
        "mom",
      ),
    );

    const manual = await run(
      recordPayment({ orderId: placed.orderId, amount: 62000, method: "transfer" }, "mom"),
    );

    const rawSms = `Dans: 5003007435 Orlogo: 62,000 Utga: ${placed.number}`;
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
          deliveryFee: 7000,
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
          deliveryFee: 7000,
          phone: "99000022",
          lines: [{ productId, quantity: 1 }],
        },
        "mom",
      ),
    );

    const rawSms = "Dans: 5003007435 Orlogo: 62,000 Utga: amjilt";
    const result = await run(ingestKhanSms({ rawSms, happenedAt: FIXED_ISO }));
    expect(result.status).toBe("unmatched");

    const outboxRows = await Effect.runPromise(db.select().from(outbox));
    expect(outboxRows.some((row) => row.kind === "unmatched_transfer")).toBe(true);

    if (result.status !== "unmatched") return;

    const assigned = await run(assignKhanCredit(result.creditId, orderA.orderId, "mom"));
    expect(assigned.attachedToManual).toBe(false);

    const doubleAssign = await runExit(assignKhanCredit(result.creditId, orderA.orderId, "mom"));
    expect(Exit.isFailure(doubleAssign)).toBe(true);
  });

  it("ignores SMS targeting a different bank account", async () => {
    const rawSms = "Dans: 5003004145 Orlogo: 62,000 Utga: 10001";
    const result = await run(ingestKhanSms({ rawSms, happenedAt: FIXED_ISO }));
    expect(result).toEqual({ status: "ignored", reason: "wrong_account" });
  });

  it("alerts on iPhone heartbeat silence >2h only during UB 09:00-22:00", async () => {
    // Outside hours (03:00 UB) even when >2h silent
    await run(
      recordDeviceHeartbeat("khan-sms-iphone", { batteryPct: 80 }),
      "2026-12-20T16:00:00.000Z",
    );
    const night = await run(checkIphoneHeartbeat(), FIXED_NIGHT_ISO);
    expect(night).toEqual({ alerted: false, reason: "outside_hours" });

    // Healthy (<2h ago)
    await run(
      recordDeviceHeartbeat("khan-sms-iphone", { batteryPct: 80 }),
      "2026-12-21T05:00:00.000Z",
    );
    const healthy = await run(checkIphoneHeartbeat(), FIXED_ISO);
    expect(healthy).toEqual({ alerted: false, reason: "healthy" });

    // Daytime UB (14:00 UB) and >2h silent -> fires alert
    await run(
      recordDeviceHeartbeat("khan-sms-iphone", { batteryPct: 50 }),
      "2026-12-21T03:00:00.000Z",
    );
    const alert = await run(checkIphoneHeartbeat(), FIXED_ISO);
    expect(alert).toEqual({ alerted: true });

    const outboxRows = await Effect.runPromise(db.select().from(outbox));
    expect(outboxRows.some((row) => row.kind === "iphone_heartbeat_alert")).toBe(true);
  });

  it("routes outbox rows to Telegram, MetaCapiSink, and WeSendSink by kind", async () => {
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

    const dispatched = await Effect.runPromise(
      Effect.gen(function* runDispatch() {
        yield* TestClock.setTime(DateTime.toEpochMillis(DateTime.makeUnsafe(FIXED_ISO)));

        return yield* dispatchOutbox();
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            Layer.succeed(Database, db),
            TestClock.layer(),
            Layer.succeed(Telegram, {
              send: (text) =>
                Effect.sync(() => {
                  telegramSent.push(text);
                }),
            }),
            Layer.succeed(MetaCapiSink, {
              sendPurchase: (row) =>
                Effect.sync(() => {
                  capiSent.push(row.text);
                }),
            }),
            Layer.succeed(WeSendSink, {
              sendSms: (row) =>
                Effect.sync(() => {
                  smsSent.push(row.text);
                }),
            }),
          ),
        ),
      ),
    );

    expect(dispatched).toEqual({ claimed: 3, sent: 3 });
    expect(telegramSent).toEqual(["paid msg"]);
    expect(capiSent).toEqual(["capi msg"]);
    expect(smsSent).toEqual(["sms msg"]);
  });
});
