import {
  DeliveryDispatchId,
  newId,
  OrderEventId,
  OrderId,
  OrderNotFound,
  OrderNumber,
  OutboxId,
  WrongOrderStatus,
} from "@amerik/contracts";
import { Database, schema, schemaV22, transaction } from "@amerik/db";
import { and, desc, eq, inArray, sum } from "drizzle-orm";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

const { customers, orderEvents, orders, outbox, payments, storeConfig } = schema;

const { deliveryDispatches } = schemaV22;

const MAX_WEBHOOK_AGE_MS = 5 * 60 * 1000;

export const DeliveryZone = Schema.Literals(["green", "yellow", "red", "aimag"]);

export type DeliveryZone = typeof DeliveryZone.Type;

export class CodOrderNotAllowedForTu extends Schema.TaggedError<
  CodOrderNotAllowedForTu,
  { readonly brand: unique symbol }
>()("CodOrderNotAllowedForTu", {
  orderId: OrderId,
  orderNumber: OrderNumber,
}) {}

export class OrderUnpaidForTu extends Schema.TaggedError<
  OrderUnpaidForTu,
  { readonly brand: unique symbol }
>()("OrderUnpaidForTu", {
  orderId: OrderId,
  orderNumber: OrderNumber,
  owed: Schema.Int,
}) {}

export class InvalidTuWebhookSignature extends Schema.TaggedError<
  InvalidTuWebhookSignature,
  { readonly brand: unique symbol }
>()("InvalidTuWebhookSignature", {
  reason: Schema.String,
}) {}

export class TuWebhookTimestampExpired extends Schema.TaggedError<
  TuWebhookTimestampExpired,
  { readonly brand: unique symbol }
>()("TuWebhookTimestampExpired", {
  timestampHeader: Schema.String,
}) {}

export class TuOrderNotFound extends Schema.TaggedError<
  TuOrderNotFound,
  { readonly brand: unique symbol }
>()("TuOrderNotFound", {
  reference: Schema.String,
}) {}

export const TuDispatchRequest = Schema.Struct({
  externalOrderNumber: Schema.TemplateLiteral([Schema.Literal("AU-"), Schema.Number]),
  address: Schema.String,
  phone: Schema.String,
  zone: DeliveryZone,
  // Decision #6, Scar #5: TU Delivery drivers NEVER collect cash.
  getMoney: Schema.Literal(0),
  note: Schema.optional(Schema.String),
});

export type TuDispatchRequest = typeof TuDispatchRequest.Type;

export const TuExternalId = Schema.NonEmptyString.pipe(Schema.brand("TuExternalId"));

export type TuExternalId = typeof TuExternalId.Type;

export interface TuDeliveryGateway {
  readonly dispatchOrder: (
    request: TuDispatchRequest,
  ) => Effect.Effect<{ readonly externalId: TuExternalId }>;
}

/** Effect port for outbound TU Delivery v3.2 API calls. */
export class TuDeliveryClient extends Context.Service<TuDeliveryClient, TuDeliveryGateway>()(
  "amerik/TuDeliveryClient",
) {}

export const TuWebhookPayload = Schema.Struct({
  orderNumber: Schema.String,
  status: Schema.String,
  externalId: Schema.optional(Schema.String),
  note: Schema.optional(Schema.String),
});

export type TuWebhookPayload = typeof TuWebhookPayload.Type;

const AIMAG_KEYWORDS = [
  "аймаг",
  "замын унаа",
  "дархан",
  "эрдэнэт",
  "орхон",
  "сэлэнгэ",
  "хөвсгөл",
  "завхан",
  "увс",
  "ховд",
  "баян-өлгий",
  "архангай",
  "өвөрхангай",
  "баянхонгор",
  "говь-алтай",
  "дорноговь",
  "дорнод",
  "дундговь",
  "говьсүмбэр",
  "хэнтий",
  "өмнөговь",
  "сүхбаатар аймаг",
  "булган",
  "aimag",
  "darkhan",
  "erdenet",
  "orkhon",
  "selenge",
  "khovd",
  "dornod",
  "dornogovi",
  "umnugovi",
];

const RED_ZONE_KEYWORDS = [
  "багануур",
  "багахангай",
  "налайх",
  "гачуурт",
  "шаргаморьт",
  "толгойт",
  "өлзийт",
  "жаргалант",
  "биокомбинат",
  "baganuur",
  "bagakhangai",
  "nalaikh",
  "gachuurt",
  "tolgoit",
];

const GREEN_ZONE_KEYWORDS = [
  "сүхбаатар дүүрэг",
  "сбд",
  "чингэлтэй",
  "чд",
  "баянгол",
  "бгд",
  "1-р хороолол",
  "3-р хороолол",
  "4-р хороолол",
  "11-р хороолол",
  "12-р хороолол",
  "13-р хороолол",
  "сансар",
  "багшийн дээд",
  "уид",
  "цирк",
  "төв талбай",
  "sukhbaatar",
  "chingeltei",
  "bayangol",
  "sansar",
];

const YELLOW_ZONE_KEYWORDS = [
  "яармаг",
  "нисэх",
  "зайсан",
  "дамбадаржаа",
  "дарь-эх",
  "7 буудал",
  "5 шар",
  "хархорин",
  "баянхошуу",
  "10-р хороолол",
  "ботаник",
  "офицер",
  "амгалан",
  "хан-уул",
  "худ",
  "сонгинохайрхан",
  "схд",
  "баянзүрх",
  "бзд",
  "yarmag",
  "nisekh",
  "zaisan",
  "khan-uul",
  "bayanzurkh",
  "songinokhairkhan",
];

/** Classifies a delivery address into UB green/yellow/red zone or aimag cargo (*замын унаа*). */
export const classifyDeliveryZone = (address: string, aimagName?: string | null): DeliveryZone => {
  if (aimagName !== undefined && aimagName !== null && aimagName.trim().length > 0) {
    return "aimag";
  }

  const normalized = address.toLowerCase();

  if (AIMAG_KEYWORDS.some((kw) => normalized.includes(kw))) return "aimag";

  if (RED_ZONE_KEYWORDS.some((kw) => normalized.includes(kw))) return "red";

  if (YELLOW_ZONE_KEYWORDS.some((kw) => normalized.includes(kw))) return "yellow";

  if (GREEN_ZONE_KEYWORDS.some((kw) => normalized.includes(kw))) return "green";

  return "yellow";
};

const toHex = (bytes: ArrayBuffer | Uint8Array): string =>
  [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

const sha256Hex = (input: string) =>
  Effect.promise(async () => {
    const encoded = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest("SHA-256", encoded);

    return toHex(digest);
  });

const constantTimeEqualHex = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false;

  let diff = 0;

  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }

  return diff === 0;
};

const computeDispatchFingerprint = (orderId: OrderId, address: string, phone: string) =>
  sha256Hex(`${orderId}|${address.trim()}|${phone.trim()}|tu_delivery`);

/** Strips a leading `AU-` prefix (case-insensitive) and returns a positive integer order number, or null. */
export const stripAuPrefix = (raw: string): number | null => {
  const cleaned = raw.trim().replace(/^au-/iu, "");

  if (!/^[1-9][0-9]*$/u.test(cleaned)) return null;

  const parsed = Number.parseInt(cleaned, 10);

  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
};

/**
 * Verifies a Dalai v3.2 HMAC-SHA256 webhook signature over `${timestampHeader}.${rawBody}`
 * and rejects timestamps outside +/-5 minutes using Effect's `DateTime.now`.
 */
export const verifyTuWebhookSignature = Effect.fn("tuDelivery.verifyWebhookSignature")(
  function* verifyTuWebhookSignature(input: {
    readonly secret: string;
    readonly timestampHeader: string;
    readonly rawBody: string;
    readonly signatureHeader: string;
  }) {
    const trimmedTimestamp = input.timestampHeader.trim();

    if (!/^[0-9]+$/u.test(trimmedTimestamp)) {
      return yield* new TuWebhookTimestampExpired({ timestampHeader: input.timestampHeader });
    }

    const parsedSeconds = Number.parseInt(trimmedTimestamp, 10);

    if (!Number.isSafeInteger(parsedSeconds) || parsedSeconds <= 0) {
      return yield* new TuWebhookTimestampExpired({ timestampHeader: input.timestampHeader });
    }

    const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
    const headerMs = parsedSeconds * 1000;

    if (Math.abs(nowMs - headerMs) > MAX_WEBHOOK_AGE_MS) {
      return yield* new TuWebhookTimestampExpired({ timestampHeader: input.timestampHeader });
    }

    const providedHex = input.signatureHeader
      .trim()
      .replace(/^sha256=/iu, "")
      .toLowerCase();

    if (!/^[0-9a-f]{64}$/u.test(providedHex)) {
      return yield* new InvalidTuWebhookSignature({ reason: "malformed_signature" });
    }

    const expectedHex = yield* Effect.promise(async () => {
      const encoder = new TextEncoder();

      const key = await crypto.subtle.importKey(
        "raw",
        encoder.encode(input.secret),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"],
      );

      const signature = await crypto.subtle.sign(
        "HMAC",
        key,
        encoder.encode(`${trimmedTimestamp}.${input.rawBody}`),
      );

      return toHex(signature);
    });

    if (!constantTimeEqualHex(providedHex, expectedHex)) {
      return yield* new InvalidTuWebhookSignature({ reason: "signature_mismatch" });
    }

    return true as const;
  },
);

/**
 * Dispatches a batch of paid prepay orders to TU Delivery with `getMoney: 0`
 * (Decision #6, Scar #5). Idempotent per `(orderId, fingerprint)`.
 */
export const dispatchTuBatch = Effect.fn("tuDelivery.dispatchBatch")(function* dispatchTuBatch(
  orderIds: ReadonlyArray<OrderId>,
  actor: string,
) {
  if (orderIds.length === 0) return [];

  const db = yield* Database;
  const client = yield* TuDeliveryClient;
  const now = DateTime.toDateUtc(yield* DateTime.now);

  // Lock in deterministic order so concurrent batches never deadlock.
  const sortedIds = [...new Set(orderIds)].toSorted();

  const lockedOrders = yield* db
    .select()
    .from(orders)
    .where(inArray(orders.id, sortedIds))
    .orderBy(orders.id)
    .for("update");

  const byId = new Map(lockedOrders.map((row) => [row.id, row] as const));

  for (const id of sortedIds) {
    if (!byId.has(id)) return yield* new OrderNotFound({ orderId: id });
  }

  const [configRow] = yield* db.select().from(storeConfig).where(eq(storeConfig.id, 1));
  const deliveryFee = configRow?.deliveryFee ?? 0;

  const results: Array<{
    readonly orderId: OrderId;
    readonly orderNumber: OrderNumber;
    readonly dispatchId: DeliveryDispatchId;
    readonly externalId: string | null;
    readonly zone: DeliveryZone;
    readonly getMoney: 0;
    readonly idempotent: boolean;
  }> = [];

  for (const orderId of sortedIds) {
    const order = byId.get(orderId);

    if (order === undefined) return yield* new OrderNotFound({ orderId });

    if (order.terms === "cod") {
      return yield* new CodOrderNotAllowedForTu({
        orderId: order.id,
        orderNumber: order.number,
      });
    }

    const [paidRow] = yield* db
      .select({ paid: sum(payments.amount).mapWith(Number) })
      .from(payments)
      .where(eq(payments.orderId, order.id));

    const paid = paidRow?.paid ?? 0;
    const owed = order.total - paid;

    if (owed > 0) {
      return yield* new OrderUnpaidForTu({
        orderId: order.id,
        orderNumber: order.number,
        owed,
      });
    }

    const customerPhone =
      order.customerId === null
        ? ""
        : ((yield* db
            .select({ phone: customers.phone })
            .from(customers)
            .where(eq(customers.id, order.customerId)))[0]?.phone ?? "");

    const address = order.address ?? "";
    const zone = classifyDeliveryZone(address, order.aimagName);
    const fingerprint = yield* computeDispatchFingerprint(order.id, address, customerPhone);

    const [existing] = yield* db
      .select()
      .from(deliveryDispatches)
      .where(
        and(
          eq(deliveryDispatches.orderId, order.id),
          eq(deliveryDispatches.fingerprint, fingerprint),
        ),
      );

    if (existing !== undefined) {
      results.push({
        orderId: order.id,
        orderNumber: order.number,
        dispatchId: existing.id,
        externalId: existing.externalId,
        zone,
        getMoney: 0,
        idempotent: true,
      });
      continue;
    }

    if (order.status !== "paid" && order.status !== "ready_to_pack") {
      return yield* new WrongOrderStatus({ orderId: order.id, status: order.status });
    }

    const dispatchId = yield* newId(DeliveryDispatchId);

    const [inserted] = yield* db
      .insert(deliveryDispatches)
      .values({
        id: dispatchId,
        orderId: order.id,
        provider: "tu_delivery",
        fingerprint,
        zone,
        getMoney: 0,
        status: "dispatched",
        payload: {
          externalOrderNumber: `AU-${order.number}`,
          address,
          phone: customerPhone,
          zone,
          getMoney: 0,
          deliveryFee,
          note: order.notes ?? undefined,
        },
        createdAt: now,
        dispatchedAt: now,
      })
      .onConflictDoNothing({
        target: [deliveryDispatches.orderId, deliveryDispatches.fingerprint],
      })
      .returning({ id: deliveryDispatches.id });

    if (inserted === undefined) {
      const [raced] = yield* db
        .select()
        .from(deliveryDispatches)
        .where(
          and(
            eq(deliveryDispatches.orderId, order.id),
            eq(deliveryDispatches.fingerprint, fingerprint),
          ),
        );

      results.push({
        orderId: order.id,
        orderNumber: order.number,
        dispatchId: raced?.id ?? dispatchId,
        externalId: raced?.externalId ?? null,
        zone,
        getMoney: 0,
        idempotent: true,
      });
      continue;
    }

    const response = yield* client.dispatchOrder({
      externalOrderNumber: `AU-${order.number}`,
      address,
      phone: customerPhone,
      zone,
      getMoney: 0,
      note: order.notes ?? undefined,
    });

    yield* db
      .update(deliveryDispatches)
      .set({ externalId: response.externalId })
      .where(eq(deliveryDispatches.id, inserted.id));

    yield* db.update(orders).set({ status: "shipped" }).where(eq(orders.id, order.id));

    yield* db.insert(orderEvents).values({
      id: yield* newId(OrderEventId),
      orderId: order.id,
      type: "shipped",
      actor,
      createdAt: now,
    });

    yield* db
      .insert(outbox)
      .values({
        id: yield* newId(OutboxId),
        kind: "order_dispatched",
        text: `TU Delivery-д өглөө #${order.number} (${zone})`,
        idempotencyKey: `order_dispatched:${order.id}:${fingerprint}`,
        payload: {
          orderId: order.id,
          orderNumber: order.number,
          provider: "tu_delivery",
          zone,
          externalId: response.externalId,
          getMoney: 0,
        },
        createdAt: now,
      })
      .onConflictDoNothing({ target: outbox.idempotencyKey });

    results.push({
      orderId: order.id,
      orderNumber: order.number,
      dispatchId: inserted.id,
      externalId: response.externalId,
      zone,
      getMoney: 0,
      idempotent: false,
    });
  }

  return results;
}, transaction);

/**
 * Handles an incoming TU Delivery v3.2 status webhook idempotently.
 * Strips the `AU-` prefix from `payload.orderNumber`.
 */
export const handleTuWebhook = Effect.fn("tuDelivery.handleWebhook")(function* handleTuWebhook(
  payload: TuWebhookPayload,
) {
  const numericOrderNumber = stripAuPrefix(payload.orderNumber);

  if (numericOrderNumber === null) {
    return yield* new TuOrderNotFound({ reference: payload.orderNumber });
  }

  const db = yield* Database;
  const now = DateTime.toDateUtc(yield* DateTime.now);
  const parsedNumber = OrderNumber.make(numericOrderNumber);

  const [order] = yield* db
    .select()
    .from(orders)
    .where(eq(orders.number, parsedNumber))
    .for("update");

  if (order === undefined) {
    return yield* new TuOrderNotFound({ reference: payload.orderNumber });
  }

  const [dispatch] = yield* db
    .select()
    .from(deliveryDispatches)
    .where(
      and(eq(deliveryDispatches.orderId, order.id), eq(deliveryDispatches.provider, "tu_delivery")),
    )
    .orderBy(desc(deliveryDispatches.createdAt))
    .limit(1)
    .for("update");

  if (dispatch === undefined) {
    return yield* new TuOrderNotFound({ reference: payload.orderNumber });
  }

  const normalizedStatus = payload.status.trim().toLowerCase();
  const isDelivered = normalizedStatus === "delivered";

  if (dispatch.status === normalizedStatus && (!isDelivered || order.status === "delivered")) {
    return {
      ok: true as const,
      orderId: order.id,
      orderNumber: order.number,
      status: dispatch.status,
      idempotent: true,
    };
  }

  yield* db
    .update(deliveryDispatches)
    .set({
      status: normalizedStatus,
      externalId: payload.externalId ?? dispatch.externalId,
      deliveredAt: isDelivered ? (dispatch.deliveredAt ?? now) : dispatch.deliveredAt,
    })
    .where(eq(deliveryDispatches.id, dispatch.id));

  if (isDelivered && order.status === "shipped") {
    yield* db.update(orders).set({ status: "delivered" }).where(eq(orders.id, order.id));
    yield* db.insert(orderEvents).values({
      id: yield* newId(OrderEventId),
      orderId: order.id,
      type: "delivered",
      actor: "tu_delivery_webhook",
      createdAt: now,
    });
  }

  return {
    ok: true as const,
    orderId: order.id,
    orderNumber: order.number,
    status: normalizedStatus,
    idempotent: false,
  };
}, transaction);
