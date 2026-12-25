import { TuDeliveryPort } from "@amerik/core";
import {
  InvalidTuWebhookSignature,
  newId,
  type OrderId,
  OrderUnpaidForTu,
  PaymentId,
  type ProductId,
  TuDeliveryUnavailable,
  type TuDispatchRequest,
  TuExternalId,
  TuWebhookTimestampExpired,
  TuZoneNotConfigured,
} from "@amerik/contracts";
import { Database, schema } from "@amerik/db";
import { and, eq } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import { beforeAll, describe, expect, it } from "vite-plus/test";

import { markDelivered, markShipped } from "../domain/orders.ts";
import { openTestShop, utcDate, withPorts } from "../test-shop.ts";
import {
  classifyDeliveryZone,
  dispatchTuBatch,
  handleTuWebhook,
  releaseTuDispatch,
  stripAuPrefix,
  tuLayer,
  verifyTuWebhookSignature,
} from "./tu-delivery.ts";

const { deliveryDispatches, orderEvents, outbox, payments, storeConfig } = schema;

const FIXED_ISO = "2025-12-21T06:53:20.000Z";

const FIXED_SECONDS = utcDate(FIXED_ISO).getTime() / 1000;

const UNIT_PRICE = 55_000;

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
  const shop = openTestShop();
  let productId: ProductId;
  let total: number;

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

  const insertOrder = async (
    terms: "prepay" | "cod",
    status: "paid" | "ready_to_pack",
    paidAmount: number,
    address?: string,
  ) => {
    const order = await shop.insertOrder(
      {
        terms,
        status,
        source: terms === "cod" ? "messenger_human" : "web",
        address: address ?? "СБД 1-р хороолол 5-р байр",
      },
      { productId, quantity: 1, unitPrice: UNIT_PRICE },
    );

    const payment = {
      id: await shop.run(newId(PaymentId)),
      orderId: order.orderId,
      amount: paidAmount,
      method: "qpay" as const,
      providerRef: `qpay-${order.orderId}`,
      actor: "test",
      createdAt: utcDate(FIXED_ISO),
    };

    await shop.query((db) =>
      db
        .insert(payments)
        .values(payment)
        .pipe(Effect.when(Effect.succeed(paidAmount > 0))),
    );

    return order;
  };

  const dispatch = (client: Layer.Layer<TuDeliveryPort>, ...orderIds: ReadonlyArray<OrderId>) =>
    withPorts(dispatchTuBatch(orderIds, "mom"), client);

  const dispatchesOf = (orderId: OrderId) =>
    shop.query((db) =>
      db
        .select()
        .from(deliveryDispatches)
        .where(eq(deliveryDispatches.orderId, orderId))
        .orderBy(deliveryDispatches.status),
    );

  beforeAll(async () => {
    productId = await shop.createProduct("tu-omega-3-90", { price: UNIT_PRICE, stock: 10 });
    const [config] = await shop.query((db) => db.select().from(storeConfig));
    total = UNIT_PRICE + config.deliveryFee;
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
    const { orderId } = await insertOrder("cod", "ready_to_pack", 0);
    const results = await shop.run(dispatch(mock.layer, orderId));

    expect(results.map((result) => result.status)).toEqual(["dispatched"]);
    expect(mock.calls).toHaveLength(1);
    expect((await dispatchesOf(orderId))[0]?.getMoney).toBe(0);
    expect((await shop.orderOf(orderId)).status).toBe("shipped");
  });

  it("rejects unpaid prepay orders from TU Delivery dispatch", async () => {
    const mock = makeMockClient();
    const { orderId } = await insertOrder("prepay", "paid", 10_000);

    expect(await shop.failureOf(dispatch(mock.layer, orderId))).toBeInstanceOf(OrderUnpaidForTu);
    expect(mock.calls).toHaveLength(0);
  });

  it("dispatches paid prepay order with getMoney: 0 and replays idempotently", async () => {
    const mock = makeMockClient();
    const { orderId, orderNumber } = await insertOrder("prepay", "paid", total);
    const first = await shop.run(dispatch(mock.layer, orderId));

    expect(first).toHaveLength(1);
    expect(first[0]?.getMoney).toBe(0);
    expect(first[0]?.zone).toBe("green");
    expect(first[0]?.idempotent).toBe(false);
    expect(mock.calls).toHaveLength(1);
    expect(mock.calls[0]?.getMoney).toBe(0);
    expect(mock.calls[0]?.externalOrderNumber).toBe(`AU-${orderNumber}`);

    const second = await shop.run(dispatch(mock.layer, orderId));

    expect(second).toHaveLength(1);
    expect(second[0]?.idempotent).toBe(true);
    expect(second[0]?.dispatchId).toBe(first[0]?.dispatchId);
    expect(mock.calls).toHaveLength(1);

    const dispatches = await dispatchesOf(orderId);

    expect(dispatches.map((row) => row.provider)).toEqual(["tu_delivery"]);
    expect(dispatches[0]?.getMoney).toBe(0);

    const dispatchedOutbox = await shop.query((db) =>
      db.select().from(outbox).where(eq(outbox.kind, "order_dispatched")),
    );

    expect(dispatchedOutbox).toHaveLength(0);
  });

  it("verifies Dalai v3.2 HMAC signatures with TestClock window enforcement", async () => {
    const rawBody = JSON.stringify({ orderNumber: "AU-10001", status: "delivered" });
    const ts = String(FIXED_SECONDS);
    const validSig = await signBody(WEBHOOK_SECRET, ts, rawBody);

    const verify = (body: string) =>
      verifyTuWebhookSignature({
        secret: WEBHOOK_SECRET,
        timestampHeader: ts,
        rawBody: body,
        signatureHeader: validSig,
      });

    expect(await shop.run(verify(rawBody), FIXED_ISO)).toBe(true);
    expect(
      await shop.failureOf(
        verify(JSON.stringify({ orderNumber: "AU-10001", status: "cancelled" })),
        FIXED_ISO,
      ),
    ).toBeInstanceOf(InvalidTuWebhookSignature);
    expect(await shop.failureOf(verify(rawBody), "2025-12-21T06:59:20.000Z")).toBeInstanceOf(
      TuWebhookTimestampExpired,
    );
  });

  it("commits pending claims before calling TU and confirms successful siblings independently", async () => {
    const first = await insertOrder("prepay", "paid", total);
    const second = await insertOrder("prepay", "paid", total);
    const db = await shop.run(Database);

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

    const batch = await shop.run(dispatch(client, first.orderId, second.orderId));

    expect(batch.find((row) => row.orderId === first.orderId)?.status).toBe("pending");
    expect(batch.find((row) => row.orderId === second.orderId)?.status).toBe("dispatched");
    expect((await shop.orderOf(second.orderId)).status).toBe("shipped");

    const statuses = async () => (await dispatchesOf(first.orderId)).map((row) => row.status);

    await shop.run(releaseTuDispatch(first.orderId));
    await shop.run(dispatch(client, first.orderId));
    expect(await statuses()).toEqual(["cancelled", "pending"]);

    await shop.run(markShipped(first.orderId, "mom"));
    expect(await statuses()).toEqual(["cancelled", "dispatched"]);

    await shop.run(markDelivered(first.orderId, "mom"));
    expect(await statuses()).toEqual(["cancelled", "delivered"]);
  });

  it("confirms once when the delivered webhook beats the HTTP response", async () => {
    const { orderId } = await insertOrder("prepay", "paid", total);
    const db = await shop.run(Database);

    const client = Layer.succeed(TuDeliveryPort, {
      validateZone: () => Effect.void,
      dispatchOrder: ({ externalOrderNumber }) =>
        handleTuWebhook({ orderNumber: externalOrderNumber, status: "delivered" }).pipe(
          Effect.provideService(Database, db),
          Effect.orDie,
          Effect.as({ externalId: TuExternalId.make("early") }),
        ),
    });

    const [result] = await shop.run(dispatch(client, orderId));

    expect(result.status).toBe("delivered");
    expect(result.externalId).toBe("early");

    const events = await shop.query((db) =>
      db.select().from(orderEvents).where(eq(orderEvents.orderId, orderId)),
    );

    expect(events.map((event) => event.type).toSorted()).toEqual(["delivered", "shipped"]);
  });

  it("handles AU-prefixed delivered webhook idempotently", async () => {
    const { orderId, orderNumber } = await insertOrder("prepay", "paid", total);
    await shop.run(dispatch(makeMockClient().layer, orderId));

    const deliver = (reference: string) =>
      shop.run(
        handleTuWebhook({ orderNumber: reference, status: "delivered", externalId: "tu-wh-1" }),
      );

    const first = await deliver(`AU-${orderNumber}`);

    expect(first.ok).toBe(true);
    expect(first.idempotent).toBe(false);

    const replay = await deliver(`au-${orderNumber}`);

    const stale = await shop.run(
      handleTuWebhook({ orderNumber: String(orderNumber), status: "on_transit" }),
    );

    expect(stale.status).toBe("delivered");
    expect(replay.ok).toBe(true);
    expect(replay.idempotent).toBe(true);
    expect((await shop.orderOf(orderId)).status).toBe("delivered");

    const deliveredEvents = await shop.query((db) =>
      db
        .select()
        .from(orderEvents)
        .where(and(eq(orderEvents.orderId, orderId), eq(orderEvents.type, "delivered"))),
    );

    expect(deliveredEvents).toHaveLength(1);
  });

  it("rolls back claimBatch with TuZoneNotConfigured and leaves zero stuck pending rows", async () => {
    const green = await insertOrder("prepay", "paid", total);
    const red = await insertOrder("prepay", "paid", total, "Налайх дүүрэг 2-р хороо");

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

    expect(
      await shop.failureOf(dispatch(partialZoneLayer, green.orderId, red.orderId)),
    ).toBeInstanceOf(TuZoneNotConfigured);
    expect(await dispatchesOf(green.orderId)).toHaveLength(0);
    expect(await dispatchesOf(red.orderId)).toHaveLength(0);
  });
});
