import { TuDeliveryPort } from "@amerik/core";
import { TuDeliveryUnavailable, type TuDispatchRequest, TuExternalId } from "@amerik/contracts";
import {
  BrandId,
  CategoryId,
  CustomerId,
  newId,
  OrderId,
  PaymentId,
  ProductId,
} from "@amerik/contracts";
import { Database, schema } from "@amerik/db";
import { testDatabase } from "@amerik/db/testing";
import { and, eq } from "drizzle-orm";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Scope from "effect/Scope";
import { TestClock } from "effect/testing";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { markDelivered, markShipped } from "../domain/orders.ts";
import {
  classifyDeliveryZone,
  dispatchTuBatch,
  handleTuWebhook,
  releaseTuDispatch,
  stripAuPrefix,
  tuLayer,
  verifyTuWebhookSignature,
} from "./tu-delivery.ts";

const {
  brands,
  categories,
  customers,
  orderEvents,
  orders,
  outbox,
  payments,
  products,
  storeConfig,
} = schema;

const { deliveryDispatches } = schema;

const FIXED_MS = 1_766_300_000_000;

const FIXED_DATE = DateTime.toDateUtc(DateTime.makeUnsafe(FIXED_MS));

const FIXED_SECONDS = Math.floor(FIXED_MS / 1000);

const WEBHOOK_SECRET = "tu-webhook-test-secret";

const signBody = async (secret: string, timestamp: string, rawBody: string): Promise<string> => {
  const encoder = new TextEncoder();

  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${rawBody}`));

  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
};

describe("TU Delivery v3.2", () => {
  let scope: Scope.Closeable;
  let db: typeof Database.Service;
  let dbLayer: Layer.Layer<Database>;
  let feeFromConfig: number;
  let customerId: CustomerId;
  let brandId: BrandId;
  let categoryId: CategoryId;
  let productId: ProductId;

  const makeMockClient = () => {
    const calls: Array<TuDispatchRequest> = [];

    const layer = Layer.succeed(TuDeliveryPort, {
      validateZone: () => Effect.void,
      dispatchOrder: (request) =>
        Effect.sync(() => {
          calls.push(request);

          return { externalId: TuExternalId.make(`tu-ext-${calls.length}`) };
        }),
    });

    return { calls, layer };
  };

  const insertOrder = async (opts: {
    readonly terms: "prepay" | "cod";
    readonly status: "new" | "paid" | "ready_to_pack" | "shipped";
    readonly paidAmount: number;
    readonly address?: string;
    readonly aimagName?: string | null;
  }) => {
    const orderId = await Effect.runPromise(newId(OrderId));
    const unitPrice = 55_000;
    const total = unitPrice + feeFromConfig;

    const [inserted] = await Effect.runPromise(
      db
        .insert(orders)
        .values({
          id: orderId,
          customerId,
          status: opts.status,
          terms: opts.terms,
          source: opts.terms === "cod" ? "messenger_human" : "web",
          fulfillment: "courier",
          address: opts.address ?? "СБД 1-р хороолол 5-р байр",
          aimagName: opts.aimagName ?? null,
          deliveryFee: feeFromConfig,
          total,
          createdAt: FIXED_DATE,
        })
        .returning({ number: orders.number }),
    );

    await Effect.runPromise(
      db.insert(schema.orderLines).values({ orderId, productId, quantity: 1, unitPrice }),
    );
    await Effect.runPromise(
      db
        .insert(payments)
        .values({
          id: await Effect.runPromise(newId(PaymentId)),
          orderId,
          amount: opts.paidAmount,
          method: "qpay",
          providerRef: `qpay-${orderId}`,
          actor: "test",
          createdAt: FIXED_DATE,
        })
        .pipe(Effect.when(Effect.succeed(opts.paidAmount > 0))),
    );

    return { orderId, orderNumber: inserted.number, total };
  };

  beforeAll(async () => {
    scope = await Effect.runPromise(Scope.make());

    const context = await Effect.runPromise(Layer.buildWithScope(testDatabase, scope));

    db = Context.get(context, Database);
    dbLayer = Layer.succeed(Database, db);

    const [configRow] = await Effect.runPromise(
      db
        .select({ deliveryFee: storeConfig.deliveryFee })
        .from(storeConfig)
        .where(eq(storeConfig.id, 1)),
    );

    feeFromConfig = configRow.deliveryFee;

    customerId = await Effect.runPromise(newId(CustomerId));
    brandId = await Effect.runPromise(newId(BrandId));
    categoryId = await Effect.runPromise(newId(CategoryId));
    productId = await Effect.runPromise(newId(ProductId));

    await Effect.runPromise(
      db.insert(customers).values({
        id: customerId,
        phone: "99112233",
        name: "Туул",
        address: "СБД 1-р хороолол",
        createdAt: FIXED_DATE,
      }),
    );

    await Effect.runPromise(
      db.insert(brands).values({
        id: brandId,
        name: "TU Test Brand",
        slug: "tu-test-brand",
        createdAt: FIXED_DATE,
      }),
    );

    await Effect.runPromise(
      db.insert(categories).values({
        id: categoryId,
        name: "TU Test Category",
        slug: "tu-test-category",
        position: 1,
        createdAt: FIXED_DATE,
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
        slug: "tu-omega-3-90",
        price: 55_000,
        stock: 10,
        createdAt: FIXED_DATE,
      }),
    );
  });

  afterAll(async () => {
    await Effect.runPromise(Scope.close(scope, Exit.void));
  });

  it("classifies UB green/yellow/red zones and aimag cargo", () => {
    expect(classifyDeliveryZone("СБД 1-р хороолол 5-р байр")).toBe("green");
    expect(classifyDeliveryZone("Яармаг Хүннү молл")).toBe("yellow");
    expect(classifyDeliveryZone("Налайх дүүрэг 2-р хороо")).toBe("red");
    expect(classifyDeliveryZone("Төв гудамж 12", "Дархан-Уул")).toBe("aimag");
    expect(classifyDeliveryZone("Эрдэнэт замын унаанд өгнө")).toBe("aimag");
  });

  it("strips AU- prefix case-insensitively and rejects invalid references", () => {
    expect(stripAuPrefix("AU-10001")).toBe(10001);
    expect(stripAuPrefix("au-42")).toBe(42);
    expect(stripAuPrefix("10005")).toBe(10005);
    expect(stripAuPrefix("AU-0")).toBeNull();
    expect(stripAuPrefix("AU-abc")).toBeNull();
    expect(stripAuPrefix("")).toBeNull();
  });

  it("sends an unpaid cash-on-delivery order to TU with nothing to collect", async () => {
    const mock = makeMockClient();
    const order = await insertOrder({ terms: "cod", status: "ready_to_pack", paidAmount: 0 });

    const results = await Effect.runPromise(
      dispatchTuBatch([order.orderId], "mom").pipe(
        Effect.provide(Layer.mergeAll(dbLayer, mock.layer)),
      ),
    );

    expect(results.map((result) => result.status)).toEqual(["dispatched"]);
    expect(mock.calls).toHaveLength(1);

    const [dispatch] = await Effect.runPromise(
      db.select().from(deliveryDispatches).where(eq(deliveryDispatches.orderId, order.orderId)),
    );

    expect(dispatch?.getMoney).toBe(0);

    const [after] = await Effect.runPromise(
      db.select().from(orders).where(eq(orders.id, order.orderId)),
    );

    expect(after?.status).toBe("shipped");
  });

  it("rejects unpaid prepay orders from TU Delivery dispatch", async () => {
    const mock = makeMockClient();
    const order = await insertOrder({ terms: "prepay", status: "paid", paidAmount: 10_000 });

    const exit = await Effect.runPromiseExit(
      dispatchTuBatch([order.orderId], "mom").pipe(
        Effect.provide(Layer.mergeAll(dbLayer, mock.layer)),
      ),
    );

    expect(Exit.isFailure(exit)).toBe(true);
    expect(Exit.isFailure(exit) ? String(exit.cause) : "").toContain("OrderUnpaidForTu");
    expect(mock.calls).toHaveLength(0);
  });

  it("dispatches paid prepay order with getMoney: 0 and replays idempotently", async () => {
    const mock = makeMockClient();
    const total = 55_000 + feeFromConfig;

    const order = await insertOrder({
      terms: "prepay",
      status: "paid",
      paidAmount: total,
      address: "СБД 1-р хороолол 5-р байр",
    });

    const first = await Effect.runPromise(
      dispatchTuBatch([order.orderId], "mom").pipe(
        Effect.provide(Layer.mergeAll(dbLayer, mock.layer)),
      ),
    );

    expect(first).toHaveLength(1);
    expect(first[0]?.getMoney).toBe(0);
    expect(first[0]?.zone).toBe("green");
    expect(first[0]?.idempotent).toBe(false);
    expect(mock.calls).toHaveLength(1);
    expect(mock.calls[0]?.getMoney).toBe(0);
    expect(mock.calls[0]?.externalOrderNumber).toBe(`AU-${order.orderNumber}`);

    const second = await Effect.runPromise(
      dispatchTuBatch([order.orderId], "mom").pipe(
        Effect.provide(Layer.mergeAll(dbLayer, mock.layer)),
      ),
    );

    expect(second).toHaveLength(1);
    expect(second[0]?.idempotent).toBe(true);
    expect(second[0]?.dispatchId).toBe(first[0]?.dispatchId);
    expect(mock.calls).toHaveLength(1);

    const dispatches = await Effect.runPromise(
      db
        .select()
        .from(deliveryDispatches)
        .where(
          and(
            eq(deliveryDispatches.orderId, order.orderId),
            eq(deliveryDispatches.provider, "tu_delivery"),
          ),
        ),
    );

    expect(dispatches).toHaveLength(1);
    expect(dispatches[0]?.getMoney).toBe(0);

    const dispatchedOutbox = await Effect.runPromise(
      db.select().from(outbox).where(eq(outbox.kind, "order_dispatched")),
    );

    expect(dispatchedOutbox).toHaveLength(0);
  });

  it("verifies Dalai v3.2 HMAC signatures with TestClock window enforcement", async () => {
    const rawBody = JSON.stringify({ orderNumber: "AU-10001", status: "delivered" });
    const ts = String(FIXED_SECONDS);
    const validSig = await signBody(WEBHOOK_SECRET, ts, rawBody);

    const ok = await Effect.runPromise(
      Effect.gen(function* run() {
        yield* TestClock.setTime(FIXED_MS);

        return yield* verifyTuWebhookSignature({
          secret: WEBHOOK_SECRET,
          timestampHeader: ts,
          rawBody,
          signatureHeader: validSig,
        });
      }).pipe(Effect.provide(TestClock.layer())),
    );

    expect(ok).toBe(true);

    const tamperedExit = await Effect.runPromiseExit(
      Effect.gen(function* run() {
        yield* TestClock.setTime(FIXED_MS);

        return yield* verifyTuWebhookSignature({
          secret: WEBHOOK_SECRET,
          timestampHeader: ts,
          rawBody: JSON.stringify({ orderNumber: "AU-10001", status: "cancelled" }),
          signatureHeader: validSig,
        });
      }).pipe(Effect.provide(TestClock.layer())),
    );

    expect(Exit.isFailure(tamperedExit)).toBe(true);
    expect(Exit.isFailure(tamperedExit) ? String(tamperedExit.cause) : "").toContain(
      "InvalidTuWebhookSignature",
    );

    const expiredExit = await Effect.runPromiseExit(
      Effect.gen(function* run() {
        yield* TestClock.setTime(FIXED_MS + 6 * 60 * 1000);

        return yield* verifyTuWebhookSignature({
          secret: WEBHOOK_SECRET,
          timestampHeader: ts,
          rawBody,
          signatureHeader: validSig,
        });
      }).pipe(Effect.provide(TestClock.layer())),
    );

    expect(Exit.isFailure(expiredExit)).toBe(true);
    expect(Exit.isFailure(expiredExit) ? String(expiredExit.cause) : "").toContain(
      "TuWebhookTimestampExpired",
    );
  });

  it("commits pending claims before calling TU and confirms successful siblings independently", async () => {
    const paidAmount = 55_000 + feeFromConfig;
    const first = await insertOrder({ terms: "prepay", status: "paid", paidAmount });
    const second = await insertOrder({ terms: "prepay", status: "paid", paidAmount });
    const ids = [first.orderId, second.orderId];

    const client = Layer.succeed(TuDeliveryPort, {
      validateZone: () => Effect.void,
      dispatchOrder: (request) =>
        Effect.gen(function* checkClaim() {
          const [claim] = yield* db
            .select()
            .from(deliveryDispatches)
            .where(eq(deliveryDispatches.fingerprint, request.fingerprint))
            .pipe(Effect.orDie);

          expect(claim.status).toBe("pending");

          const early = yield* Effect.exit(
            releaseTuDispatch(claim.orderId).pipe(Effect.provideService(Database, db)),
          );

          expect(Exit.isFailure(early)).toBe(true);

          return yield* request.externalOrderNumber === `AU-${first.orderNumber}`
            ? Effect.fail(new TuDeliveryUnavailable())
            : Effect.succeed({ externalId: TuExternalId.make("accepted") });
        }),
    });

    const batch = await Effect.runPromise(
      dispatchTuBatch(ids, "mom").pipe(Effect.provide(Layer.merge(dbLayer, client))),
    );

    expect(batch.find((row) => row.orderId === first.orderId)?.status).toBe("pending");
    expect(batch.find((row) => row.orderId === second.orderId)?.status).toBe("dispatched");

    const [order] = await Effect.runPromise(
      db.select().from(orders).where(eq(orders.id, second.orderId)),
    );

    expect(order.status).toBe("shipped");

    const unanswered = [first.orderId] as const;

    const statuses = () =>
      Effect.runPromise(
        db
          .select({ status: deliveryDispatches.status })
          .from(deliveryDispatches)
          .where(eq(deliveryDispatches.orderId, first.orderId))
          .orderBy(deliveryDispatches.status),
      ).then((rows) => rows.map((row) => row.status));

    await Effect.runPromise(releaseTuDispatch(first.orderId).pipe(Effect.provide(dbLayer)));
    await Effect.runPromise(
      dispatchTuBatch(unanswered, "mom").pipe(Effect.provide(Layer.merge(dbLayer, client))),
    );
    expect(await statuses()).toEqual(["cancelled", "pending"]);

    await Effect.runPromise(markShipped(first.orderId, "mom").pipe(Effect.provide(dbLayer)));
    expect(await statuses()).toEqual(["cancelled", "dispatched"]);

    await Effect.runPromise(markDelivered(first.orderId, "mom").pipe(Effect.provide(dbLayer)));
    expect(await statuses()).toEqual(["cancelled", "delivered"]);
  });

  it("confirms once when the delivered webhook beats the HTTP response", async () => {
    const order = await insertOrder({
      terms: "prepay",
      status: "paid",
      paidAmount: 55_000 + feeFromConfig,
    });

    const client = Layer.succeed(TuDeliveryPort, {
      validateZone: () => Effect.void,
      dispatchOrder: ({ externalOrderNumber }) =>
        handleTuWebhook({ orderNumber: externalOrderNumber, status: "delivered" }).pipe(
          Effect.provideService(Database, db),
          Effect.orDie,
          Effect.as({ externalId: TuExternalId.make("early") }),
        ),
    });

    const [result] = await Effect.runPromise(
      dispatchTuBatch([order.orderId], "mom").pipe(Effect.provide(Layer.merge(dbLayer, client))),
    );

    expect(result.status).toBe("delivered");
    expect(result.externalId).toBe("early");

    const events = await Effect.runPromise(
      db.select().from(orderEvents).where(eq(orderEvents.orderId, order.orderId)),
    );

    expect(events.map((event) => event.type).toSorted()).toEqual(["delivered", "shipped"]);
  });

  it("handles AU-prefixed delivered webhook idempotently", async () => {
    const mock = makeMockClient();
    const total = 55_000 + feeFromConfig;

    const order = await insertOrder({
      terms: "prepay",
      status: "paid",
      paidAmount: total,
    });

    await Effect.runPromise(
      dispatchTuBatch([order.orderId], "mom").pipe(
        Effect.provide(Layer.mergeAll(dbLayer, mock.layer)),
      ),
    );

    const first = await Effect.runPromise(
      handleTuWebhook({
        orderNumber: `AU-${order.orderNumber}`,
        status: "delivered",
        externalId: "tu-wh-1",
      }).pipe(Effect.provide(dbLayer)),
    );

    expect(first.ok).toBe(true);
    expect(first.idempotent).toBe(false);

    const replay = await Effect.runPromise(
      handleTuWebhook({
        orderNumber: `au-${order.orderNumber}`,
        status: "delivered",
        externalId: "tu-wh-1",
      }).pipe(Effect.provide(dbLayer)),
    );

    const stale = await Effect.runPromise(
      handleTuWebhook({ orderNumber: String(order.orderNumber), status: "on_transit" }).pipe(
        Effect.provide(dbLayer),
      ),
    );

    expect(stale.status).toBe("delivered");
    expect(replay.ok).toBe(true);
    expect(replay.idempotent).toBe(true);

    const [updatedOrder] = await Effect.runPromise(
      db.select().from(orders).where(eq(orders.id, order.orderId)),
    );

    expect(updatedOrder?.status).toBe("delivered");

    const deliveredEvents = await Effect.runPromise(
      db
        .select()
        .from(orderEvents)
        .where(and(eq(orderEvents.orderId, order.orderId), eq(orderEvents.type, "delivered"))),
    );

    expect(deliveredEvents).toHaveLength(1);
  });

  it("rolls back claimBatch with TuZoneNotConfigured and leaves zero stuck pending rows", async () => {
    const greenOrder = await insertOrder({
      terms: "prepay",
      status: "paid",
      paidAmount: 55_000 + feeFromConfig,
      address: "СБД 1-р хороолол 5-р байр",
    });

    const redOrder = await insertOrder({
      terms: "prepay",
      status: "paid",
      paidAmount: 55_000 + feeFromConfig,
      address: "Налайх дүүрэг 2-р хороо",
    });

    const partialZoneLayer = tuLayer({
      url: "https://tu.example.test",
      username: "u",
      password: Redacted.make("p"),
      sender: 1,
      zones: {
        green: Option.some(101),
        yellow: Option.none(),
        red: Option.none(),
        aimag: Option.none(),
      },
    });

    const exit = await Effect.runPromiseExit(
      dispatchTuBatch([greenOrder.orderId, redOrder.orderId], "mom").pipe(
        Effect.provide(Layer.mergeAll(dbLayer, partialZoneLayer)),
      ),
    );

    expect(Exit.isFailure(exit)).toBe(true);
    expect(Exit.isFailure(exit) ? String(exit.cause) : "").toContain("TuZoneNotConfigured");

    const greenRows = await Effect.runPromise(
      db
        .select()
        .from(deliveryDispatches)
        .where(eq(deliveryDispatches.orderId, greenOrder.orderId)),
    );

    const redRows = await Effect.runPromise(
      db.select().from(deliveryDispatches).where(eq(deliveryDispatches.orderId, redOrder.orderId)),
    );

    expect(greenRows).toHaveLength(0);
    expect(redRows).toHaveLength(0);
  });
});
