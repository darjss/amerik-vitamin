import { TuDeliveryPort } from "@amerik/core";
import {
  InvalidTuWebhookSignature,
  newId,
  OrderId,
  OrderNotFound,
  OrderUnpaidForTu,
  PaymentId,
  type ProductId,
  TuDeliveryUnavailable,
  type TuDispatchRequest,
  TuExternalId,
  type TuWebhookPayload,
  TuWebhookTimestampExpired,
  TuZoneNotConfigured,
  WrongOrderStatus,
} from "@amerik/contracts";
import { Database, schema } from "@amerik/db";
import { and, eq, like } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import { beforeAll, describe, expect, it } from "vite-plus/test";

import { classifyDeliveryZone } from "../domain/delivery-zone.ts";
import { cancelOrder, markDelivered, markShipped } from "../domain/orders.ts";
import { listPackingQueue } from "../domain/packing.ts";
import { openTestShop, utcDate, withPorts } from "../test-shop.ts";
import {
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

  it("matches whole words in an address, with or without a case ending", () => {
    expect(classifyDeliveryZone("СБД, 1-р хороо, Худалдааны төв")).toBe("green");
    expect(classifyDeliveryZone("ХУД, 15-р хороо")).toBe("yellow");
    expect(classifyDeliveryZone("ХУД-ын 15-р хороо")).toBe("yellow");
    expect(classifyDeliveryZone("Чингэлтэй, Увсанхүү гудамж")).toBe("green");
    expect(classifyDeliveryZone("Налайхын төв, 3-р байр")).toBe("red");
    expect(classifyDeliveryZone("Дарханд автобусаар")).toBe("aimag");
    expect(classifyDeliveryZone("Увсын төв")).toBe("aimag");
    expect(classifyDeliveryZone("Увсад")).toBe("aimag");
    expect(classifyDeliveryZone("Увсаас")).toBe("aimag");
    expect(classifyDeliveryZone("СБД, Увсанхүү гудамж")).toBe("green");
    expect(classifyDeliveryZone("СБДын 6-р хороо")).toBe("green");
    expect(classifyDeliveryZone("СБД, Худалдааны гудамж, худагийн хажууд")).toBe("green");
    expect(classifyDeliveryZone("СБД6-р хороо")).toBe("green");
    expect(classifyDeliveryZone("БГД3 хороолол")).toBe("green");
    expect(classifyDeliveryZone("налайх2")).toBe("red");
  });

  it("sends the zone chosen at checkout and shows the same one on the pack screen", async () => {
    const mock = makeMockClient();
    const line = { productId, quantity: 1, unitPrice: UNIT_PRICE };
    const address = "Яармаг, 4-р байр";

    const chosen = await shop.insertOrder(
      { status: "ready_to_pack", terms: "cod", address, deliveryZone: "green" },
      line,
    );

    const guessed = await shop.insertOrder(
      { status: "ready_to_pack", terms: "cod", address },
      line,
    );

    const queue = await shop.run(listPackingQueue());
    const shown = new Map(queue.orders.map((order) => [order.id, order.deliveryZone]));

    expect([shown.get(chosen.orderId), shown.get(guessed.orderId)]).toEqual(["green", "yellow"]);

    await shop.run(dispatch(mock.layer, chosen.orderId, guessed.orderId));

    expect(new Map(mock.calls.map((call) => [call.externalOrderNumber, call.zone]))).toEqual(
      new Map([
        [`AU-${chosen.orderNumber}`, "green"],
        [`AU-${guessed.orderNumber}`, "yellow"],
      ]),
    );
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

  it("refuses a part-paid prepay order and still sends the rest of the batch", async () => {
    const mock = makeMockClient();
    const owing = await insertOrder("prepay", "paid", 10_000);
    const paid = await insertOrder("prepay", "paid", total);
    const missing = await shop.run(newId(OrderId));

    const results = await shop.run(dispatch(mock.layer, owing.orderId, missing, paid.orderId));

    expect(new Map(results.map((result) => [result.orderId, result]))).toMatchObject(
      new Map<OrderId, object>([
        [
          owing.orderId,
          {
            status: "refused",
            reason: new OrderUnpaidForTu({ ...owing, owed: total - 10_000 }),
          },
        ],
        [missing, { status: "refused", reason: new OrderNotFound({ orderId: missing }) }],
        [paid.orderId, { status: "dispatched" }],
      ]),
    );
    expect(mock.calls.map((call) => call.externalOrderNumber)).toEqual([`AU-${paid.orderNumber}`]);
    expect((await shop.orderOf(owing.orderId)).status).toBe("paid");
    expect((await shop.orderOf(paid.orderId)).status).toBe("shipped");
  });

  it("puts an order back in the queue when TU cancels it, then sends it again or cancels it once", async () => {
    const mock = makeMockClient();
    const before = (await shop.stockOf(productId)) ?? 0;
    const { orderId, orderNumber } = await insertOrder("cod", "ready_to_pack", 0);
    const reference = { orderNumber: `AU-${orderNumber}` };

    const alerts = async () =>
      (
        await shop.query((db) => db.select().from(outbox).where(eq(outbox.kind, "bot_handoff")))
      ).filter((row) => row.text.includes(`#${orderNumber}`)).length;

    await shop.run(dispatch(mock.layer, orderId));
    const [sent] = await dispatchesOf(orderId);

    const cancelled = handleTuWebhook({
      ...reference,
      externalId: sent.externalId ?? undefined,
      status: "cancelled",
      driverComment: "Утсаа авсангүй",
    });

    await shop.run(cancelled);
    expect((await shop.orderOf(orderId)).status).toBe("ready_to_pack");
    expect(await alerts()).toBe(1);
    expect(await shop.stockOf(productId)).toBe(before - 1);

    const [resent] = await shop.run(dispatch(mock.layer, orderId));

    expect(resent).toMatchObject({ status: "dispatched", idempotent: false });
    expect(mock.calls).toHaveLength(2);
    expect(mock.calls[1].fingerprint).not.toBe(mock.calls[0].fingerprint);

    expect((await shop.run(cancelled)).idempotent).toBe(true);

    const retried = handleTuWebhook({
      ...reference,
      externalId: sent.externalId ?? undefined,
      status: "picked_up",
    });

    expect((await shop.run(retried)).idempotent).toBe(true);
    expect((await shop.orderOf(orderId)).status).toBe("shipped");
    expect(await alerts()).toBe(1);

    const second = { ...reference, externalId: "tu-ext-2" };
    expect((await shop.run(handleTuWebhook({ ...second, status: "picked_up" }))).idempotent).toBe(
      false,
    );
    await shop.run(handleTuWebhook({ ...second, status: "cancelled" }));
    expect((await shop.run(retried)).idempotent).toBe(true);
    expect((await shop.orderOf(orderId)).status).toBe("ready_to_pack");
    await shop.run(cancelOrder(orderId, "mom"));
    expect(await shop.stockOf(productId)).toBe(before);
    expect(await shop.failureOf(cancelOrder(orderId, "mom"))).toBeInstanceOf(WrongOrderStatus);
    expect(await shop.stockOf(productId)).toBe(before);
  });

  it("follows TU when a released or cancelled send turns out to be with them", async () => {
    const silent = Layer.succeed(TuDeliveryPort, {
      validateZone: () => Effect.void,
      dispatchOrder: () => Effect.fail(new TuDeliveryUnavailable()),
    });

    const mock = makeMockClient();
    const { orderId, orderNumber } = await insertOrder("prepay", "paid", total);

    const hear = (status: TuWebhookPayload["status"], updatedAt?: string) =>
      shop.run(
        handleTuWebhook({ orderNumber: `AU-${orderNumber}`, orderId: 9001, status, updatedAt }),
      );

    await shop.run(dispatch(silent, orderId));
    await shop.run(releaseTuDispatch(orderId));
    await hear("picked_up", "2025-12-21 09:00:00");
    expect((await shop.orderOf(orderId)).status).toBe("shipped");

    const [again] = await shop.run(dispatch(mock.layer, orderId));

    expect(again).toMatchObject({
      status: "refused",
      reason: new WrongOrderStatus({ orderId, status: "shipped" }),
    });
    expect(mock.calls).toHaveLength(0);

    await hear("cancelled", "2025-12-21 11:00:00");
    expect((await shop.orderOf(orderId)).status).toBe("ready_to_pack");

    const late = [
      await hear("picked_up"),
      await hear("picked_up", "2025-12-21 09:00:00"),
      await hear("on_transit", "2025-12-21 10:00:00"),
      await hear("delivered", "2025-12-21 10:30:00"),
    ];

    expect(late.every(({ idempotent }) => idempotent)).toBe(true);
    expect((await shop.orderOf(orderId)).status).toBe("ready_to_pack");

    await hear("awaiting_delivery", "2025-12-21 12:00:00");
    expect((await shop.orderOf(orderId)).status).toBe("shipped");
    expect((await hear("cancelled", "2025-12-21 11:00:00")).idempotent).toBe(true);
    expect((await shop.orderOf(orderId)).status).toBe("shipped");

    await hear("delivered");
    expect((await shop.orderOf(orderId)).status).toBe("delivered");
  });

  it("warns about a second parcel and leaves a cancelled order cancelled", async () => {
    const silent = Layer.succeed(TuDeliveryPort, {
      validateZone: () => Effect.void,
      dispatchOrder: () => Effect.fail(new TuDeliveryUnavailable()),
    });

    const resent = await insertOrder("prepay", "paid", total);
    const dropped = await insertOrder("prepay", "paid", total);

    await shop.run(dispatch(silent, resent.orderId, dropped.orderId));
    await shop.run(releaseTuDispatch(resent.orderId));
    await shop.run(releaseTuDispatch(dropped.orderId));
    await shop.run(dispatch(makeMockClient().layer, resent.orderId));
    await shop.run(cancelOrder(dropped.orderId, "mom"));

    for (const { orderNumber } of [resent, dropped]) {
      await shop.run(
        handleTuWebhook({ orderNumber: `AU-${orderNumber}`, orderId: 9002, status: "picked_up" }),
      );
    }

    const warnings = await shop.query((db) =>
      db.select().from(outbox).where(like(outbox.text, "Анхаар: TU%")),
    );

    expect(warnings.map((row) => row.text.match(/#\d+/u)?.[0])).toEqual([
      `#${resent.orderNumber}`,
      `#${dropped.orderNumber}`,
    ]);
    expect((await shop.orderOf(resent.orderId)).status).toBe("shipped");
    expect((await shop.orderOf(dropped.orderId)).status).toBe("cancelled");

    await shop.run(
      handleTuWebhook({
        orderNumber: `AU-${resent.orderNumber}`,
        orderId: 9002,
        status: "cancelled",
      }),
    );
    expect((await shop.orderOf(resent.orderId)).status).toBe("shipped");
  });

  it("dispatches paid prepay order with getMoney: 0 and replays idempotently", async () => {
    const mock = makeMockClient();
    const { orderId, orderNumber } = await insertOrder("prepay", "paid", total);
    const first = await shop.run(dispatch(mock.layer, orderId));

    expect(first).toMatchObject([{ getMoney: 0, zone: "green", idempotent: false }]);
    expect(mock.calls).toHaveLength(1);
    expect(mock.calls[0]?.getMoney).toBe(0);
    expect(mock.calls[0]?.externalOrderNumber).toBe(`AU-${orderNumber}`);

    const second = await shop.run(dispatch(mock.layer, orderId));

    expect(second).toEqual([{ ...first[0], idempotent: true }]);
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

    expect(result).toMatchObject({ status: "delivered", externalId: "early" });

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

  it("refuses a zone without a TU number and leaves no pending row", async () => {
    const { orderId } = await insertOrder("prepay", "paid", total, "Налайх дүүрэг 2-р хороо");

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

    expect(await shop.run(dispatch(partialZoneLayer, orderId))).toEqual([
      { orderId, status: "refused", reason: new TuZoneNotConfigured({ zone: "red" }) },
    ]);
    expect(await dispatchesOf(orderId)).toHaveLength(0);
  });
});
