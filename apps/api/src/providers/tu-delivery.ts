import {
  InvalidTuWebhookSignature,
  OrderUnpaidForTu,
  TuWebhookTimestampExpired,
  TuOrderNotFound,
  TuDeliveryUnavailable,
  TuZoneNotConfigured,
  TuDispatchResult,
  TuWebhookPayload,
  TuExternalId,
  DeliveryDispatchId,
  OrderNumber,
  WrongOrderStatus,
  newId,
  type OrderId,
  type TuDispatchRequest,
  type DeliveryZone,
} from "@amerik/contracts";
import { TuDeliveryPort } from "@amerik/core";
import { Database, dieOnDatabaseError, schema, transaction } from "@amerik/db";
import { and, desc, eq } from "drizzle-orm";
import * as Config from "effect/Config";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import {
  FetchHttpClient,
  HttpClient,
  HttpClientRequest,
  HttpClientResponse,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";
import { sha256Hex, verifyHmacSha256 } from "../http/crypto";
import {
  deductOrderStockOnce,
  ensureMutable,
  lockOrder,
  unansweredByTu,
  owed,
  requirePackingLines,
  setStatus,
} from "../domain/orders";

const { customers, orders, deliveryDispatches } = schema;

const MAX_WEBHOOK_AGE_MS = 5 * 60 * 1000;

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

export const classifyDeliveryZone = (address: string, aimagName?: string | null): DeliveryZone => {
  const normalized = address.toLowerCase();
  const contains = (word: string) => normalized.includes(word);

  return Match.value(normalized).pipe(
    Match.withReturnType<DeliveryZone>(),
    Match.when(
      () => Boolean(aimagName?.trim()) || AIMAG_KEYWORDS.some(contains),
      () => "aimag",
    ),
    Match.when(
      () => RED_ZONE_KEYWORDS.some(contains),
      () => "red",
    ),
    Match.when(
      () => YELLOW_ZONE_KEYWORDS.some(contains),
      () => "yellow",
    ),
    Match.when(
      () => GREEN_ZONE_KEYWORDS.some(contains),
      () => "green",
    ),
    Match.orElse(() => "yellow"),
  );
};

export const stripAuPrefix = (raw: string) => {
  const cleaned = raw.trim().replace(/^au-/iu, "");
  const value = Number(cleaned);

  return /^[1-9][0-9]*$/u.test(cleaned) && Number.isSafeInteger(value) && value <= 2147483647
    ? value
    : null;
};

export const verifyTuWebhookSignature = Effect.fn("tu.verifySignature")(
  function* verifyTuWebhookSignature(input: {
    secret: string;
    timestampHeader: string;
    rawBody: string;
    signatureHeader: string;
  }) {
    const { timestampHeader, rawBody, signatureHeader, secret } = input;
    const timestamp = Number(timestampHeader);
    const now = DateTime.toEpochMillis(yield* DateTime.now);
    yield* Effect.succeed(timestamp).pipe(
      Effect.filterOrFail(
        (seconds) =>
          /^[0-9]+$/u.test(timestampHeader) &&
          Number.isSafeInteger(seconds) &&
          seconds > 0 &&
          Math.abs(now - seconds * 1000) <= MAX_WEBHOOK_AGE_MS,
        () => new TuWebhookTimestampExpired({ timestampHeader }),
      ),
    );

    const signature = signatureHeader
      .trim()
      .replace(/^sha256=/iu, "")
      .toLowerCase();

    return yield* verifyHmacSha256(secret, `${timestampHeader}.${rawBody}`, signature, "hex").pipe(
      Effect.filterOrFail(
        Boolean,
        () => new InvalidTuWebhookSignature({ reason: "signature_mismatch" }),
      ),
    );
  },
);

const optionalZoneId = (name: string) =>
  Config.Int(name).pipe(Config.option, Config.map(Option.filter((value) => value > 0)));

export const tuConfig = Config.all({
  url: Config.String("DELIVERY_API_URL"),
  username: Config.String("DELIVERY_USERNAME"),
  password: Config.Redacted("DELIVERY_PASSWORD"),
  sender: Config.Int("DELIVERY_SENDERID"),
  zones: Config.all({
    green: optionalZoneId("DELIVERY_ZONE_GREEN"),
    yellow: optionalZoneId("DELIVERY_ZONE_YELLOW"),
    red: optionalZoneId("DELIVERY_ZONE_RED"),
    aimag: optionalZoneId("DELIVERY_ZONE_AIMAG"),
  }),
});

const requireZoneId = (config: Effect.Success<typeof tuConfig>, zone: DeliveryZone) =>
  Option.match(config.zones[zone], {
    onNone: () => Effect.fail(new TuZoneNotConfigured({ zone })),
    onSome: Effect.succeed,
  });

export const tuLayer = (config: Effect.Success<typeof tuConfig>) =>
  Layer.effect(
    TuDeliveryPort,
    Effect.gen(function* tuClient() {
      const http = HttpClient.filterStatusOk(yield* HttpClient.HttpClient);

      return TuDeliveryPort.of({
        validateZone: (zone) => Effect.asVoid(requireZoneId(config, zone)),
        dispatchOrder: Effect.fn("tu.dispatchOrder")(function* dispatchOrder(
          input: TuDispatchRequest,
        ) {
          const zoneId = yield* requireZoneId(config, input.zone);

          const deliveryDate = DateTime.formatIsoDate(
            DateTime.add(yield* DateTime.now, { hours: 8 }),
          );

          const request = HttpClientRequest.post(
            `${config.url.replace(/\/$/u, "")}/setDelivery`,
          ).pipe(
            HttpClientRequest.basicAuth(config.username, config.password),
            HttpClientRequest.setHeader("Idempotency-Key", input.fingerprint),
            HttpClientRequest.bodyJsonUnsafe({
              order: {
                orderId: stripAuPrefix(input.externalOrderNumber),
                orderNumber: input.externalOrderNumber,
                recipientPhone: input.phone,
                recipientAddress: input.address,
                recipientAddressZoneId: zoneId,
                senderId: config.sender,
                getMoney: input.getMoney,
                orderDesc: input.note ?? "",
                deliveryDate,
              },
            }),
          );

          return yield* http.execute(request).pipe(
            Effect.flatMap(
              HttpClientResponse.schemaBodyJson(
                Schema.Struct({ orderId: Schema.Int.check(Schema.isGreaterThan(0)) }),
              ),
            ),
            Effect.map((body) => ({ externalId: TuExternalId.make(String(body.orderId)) })),
            Effect.timeout("20 seconds"),
            Effect.mapError(() => new TuDeliveryUnavailable()),
          );
        }),
      });
    }),
  ).pipe(Layer.provide(FetchHttpClient.layer));

const claimBatch = Effect.fn("tu.claimBatch")(function* claimBatch(ids: ReadonlyArray<OrderId>) {
  const db = yield* Database;
  const client = yield* TuDeliveryPort;

  return yield* Effect.forEach([...new Set(ids)].toSorted(), (orderId) =>
    Effect.gen(function* claim() {
      const order = yield* lockOrder(orderId);
      const orderNumber = order.number;
      const balance = yield* owed(order);
      yield* Effect.fail(new OrderUnpaidForTu({ orderId, orderNumber, owed: balance })).pipe(
        Effect.when(Effect.succeed(order.terms === "prepay" && balance > 0)),
      );

      const [customer] =
        order.customerId === null
          ? []
          : yield* db
              .select({ phone: customers.phone })
              .from(customers)
              .where(eq(customers.id, order.customerId));

      const phone = customer?.phone ?? "";
      const address = order.address ?? "";
      const zone = classifyDeliveryZone(address, order.aimagName);

      const fingerprint = yield* sha256Hex(
        `${orderId}|${address.trim()}|${phone.trim()}|tu_delivery`,
      );

      const request: TuDispatchRequest = {
        externalOrderNumber: `AU-${orderNumber}`,
        fingerprint,
        zone,
        phone,
        address,
        getMoney: 0,
        note: order.notes ?? undefined,
      };

      const [existing] = yield* db
        .select()
        .from(deliveryDispatches)
        .where(
          and(
            eq(deliveryDispatches.orderId, orderId),
            eq(deliveryDispatches.fingerprint, fingerprint),
          ),
        );

      const dispatch = yield* Option.match(Option.fromNullishOr(existing), {
        onSome: (row) => Effect.succeed(row),
        onNone: () =>
          Effect.gen(function* reserve() {
            yield* ensureMutable(order);
            yield* Effect.fail(new WrongOrderStatus({ orderId, status: order.status })).pipe(
              Effect.when(
                Effect.succeed(
                  order.status !== "paid" &&
                    order.status !== "ready_to_pack" &&
                    !(order.status === "new" && order.terms === "cod"),
                ),
              ),
            );
            yield* requirePackingLines(orderId);
            yield* client.validateZone(zone);

            const [inserted] = yield* db
              .insert(deliveryDispatches)
              .values({
                id: yield* newId(DeliveryDispatchId),
                orderId,
                provider: "tu_delivery",
                fingerprint,
                zone,
                getMoney: 0,
                status: "pending",
                payload: request,
                createdAt: DateTime.toDateUtc(yield* DateTime.now),
              })
              .returning();

            return inserted;
          }),
      });

      const result = yield* Schema.decodeUnknownEffect(TuDispatchResult)({
        orderId,
        orderNumber,
        dispatchId: dispatch.id,
        zone,
        getMoney: 0,
        externalId: dispatch.externalId,
        status: dispatch.status,
        idempotent: existing !== undefined,
      }).pipe(Effect.orDie);

      return { request, result };
    }),
  );
}, transaction);

const shipDispatch = Effect.fn("tu.shipDispatch")(function* shipDispatch(
  order: typeof orders.$inferSelect,
  actor: string,
) {
  yield* deductOrderStockOnce(order, actor);
  yield* setStatus(order.id, "shipped", actor);
});

const confirmDispatch = Effect.fn("tu.confirmDispatch")(function* confirmDispatch(
  result: TuDispatchResult,
  externalId: TuExternalId,
  actor: string,
) {
  const db = yield* Database;
  const order = yield* lockOrder(result.orderId);

  const [current] = yield* db
    .select()
    .from(deliveryDispatches)
    .where(eq(deliveryDispatches.id, result.dispatchId))
    .for("update");

  const pending = current.status === "pending";

  const [updated] = yield* db
    .update(deliveryDispatches)
    .set({
      status: pending ? "dispatched" : current.status,
      externalId: current.externalId ?? externalId,
      dispatchedAt: current.dispatchedAt ?? DateTime.toDateUtc(yield* DateTime.now),
    })
    .where(eq(deliveryDispatches.id, result.dispatchId))
    .returning();

  yield* shipDispatch(order, actor).pipe(Effect.when(Effect.succeed(pending)));

  return yield* Schema.decodeUnknownEffect(TuDispatchResult)({
    ...result,
    externalId: updated.externalId,
    status: updated.status,
  }).pipe(Effect.orDie);
}, transaction);

const noteNoAnswer = Effect.fn("tu.noteNoAnswer")(function* noteNoAnswer(result: TuDispatchResult) {
  const db = yield* Database;

  yield* db
    .update(deliveryDispatches)
    .set({ dispatchedAt: DateTime.toDateUtc(yield* DateTime.now) })
    .where(
      and(eq(deliveryDispatches.id, result.dispatchId), eq(deliveryDispatches.status, "pending")),
    )
    .pipe(dieOnDatabaseError);
});

export const dispatchTuBatch = Effect.fn("tu.dispatchBatch")(function* dispatchTuBatch(
  ids: ReadonlyArray<OrderId>,
  actor: string,
) {
  const client = yield* TuDeliveryPort;
  const claims = yield* claimBatch(ids);

  return yield* Effect.forEach(claims, ({ request, result }) =>
    result.idempotent
      ? Effect.succeed(result)
      : Effect.gen(function* submit() {
          const response = yield* Effect.result(client.dispatchOrder(request));

          return yield* Result.match(response, {
            onFailure: (error) =>
              Match.value(error).pipe(
                Match.tag("TuZoneNotConfigured", (zoneError) => Effect.fail(zoneError)),
                Match.orElse((unavailable) =>
                  Effect.logWarning("TU dispatch pending", {
                    dispatchId: result.dispatchId,
                    error: unavailable._tag,
                  }).pipe(Effect.andThen(noteNoAnswer(result)), Effect.as(result)),
                ),
              ),
            onSuccess: ({ externalId }) => confirmDispatch(result, externalId, actor),
          });
        }),
  );
});

export const releaseTuDispatch = Effect.fn("tu.releaseDispatch")(function* releaseTuDispatch(
  orderId: OrderId,
) {
  const db = yield* Database;
  const order = yield* lockOrder(orderId);

  const [pending] = yield* db
    .select()
    .from(deliveryDispatches)
    .where(yield* unansweredByTu(orderId))
    .for("update");

  const { id, fingerprint } = yield* Effect.fromNullishOr(pending).pipe(
    Effect.mapError(() => new WrongOrderStatus({ orderId, status: order.status })),
  );

  yield* db
    .update(deliveryDispatches)
    .set({ status: "cancelled", fingerprint: `${fingerprint}|${id}` })
    .where(eq(deliveryDispatches.id, id));
}, transaction);

const progress = [
  "pending",
  "dispatched",
  "awaiting_delivery",
  "picked_up",
  "on_transit",
  "cancelled",
  "delivered",
];

export const handleTuWebhook = Effect.fn("tu.handleWebhook")(function* handleTuWebhook(
  payload: TuWebhookPayload,
) {
  const db = yield* Database;
  const missing = () => new TuOrderNotFound({ reference: payload.orderNumber });

  const number = yield* Effect.fromOption(
    Option.fromNullishOr(stripAuPrefix(payload.orderNumber)),
    missing,
  );

  const [found] = yield* db
    .select()
    .from(orders)
    .where(eq(orders.number, OrderNumber.make(number)))
    .for("update");

  const order = yield* Effect.fromOption(Option.fromNullishOr(found), missing);

  const [latest] = yield* db
    .select()
    .from(deliveryDispatches)
    .where(
      and(eq(deliveryDispatches.orderId, order.id), eq(deliveryDispatches.provider, "tu_delivery")),
    )
    .orderBy(desc(deliveryDispatches.createdAt))
    .limit(1)
    .for("update");

  const dispatch = yield* Effect.fromOption(Option.fromNullishOr(latest), missing);

  const idempotent =
    order.status === "delivered" ||
    progress.indexOf(dispatch.status) >= progress.indexOf(payload.status);

  const delivered = payload.status === "delivered";
  yield* Effect.gen(function* advance() {
    const now = DateTime.toDateUtc(yield* DateTime.now);
    const ship = dispatch.status === "pending" && payload.status !== "cancelled";

    yield* db
      .update(deliveryDispatches)
      .set({
        status: payload.status,
        externalId: dispatch.externalId ?? payload.externalId ?? payload.orderId?.toString(),
        dispatchedAt: ship ? now : dispatch.dispatchedAt,
        deliveredAt: delivered ? now : dispatch.deliveredAt,
      })
      .where(eq(deliveryDispatches.id, dispatch.id));

    yield* shipDispatch(order, "tu_delivery_webhook").pipe(Effect.when(Effect.succeed(ship)));
    yield* setStatus(order.id, "delivered", "tu_delivery_webhook").pipe(
      Effect.when(Effect.succeed(delivered && (ship || order.status === "shipped"))),
    );
  }).pipe(Effect.when(Effect.succeed(!idempotent)));

  return {
    ok: true,
    orderId: order.id,
    orderNumber: order.number,
    status: idempotent ? dispatch.status : payload.status,
    idempotent,
  };
}, transaction);

export const tuWebhookRoute = Effect.fn("tu.webhook")(
  function* tuWebhookRoute(secret: Redacted.Redacted<string>) {
    const req = yield* HttpServerRequest.HttpServerRequest;
    const rawBody = yield* req.text;
    yield* verifyTuWebhookSignature({
      secret: Redacted.value(secret),
      rawBody,
      signatureHeader: req.headers["x-signature"] ?? "",
      timestampHeader: req.headers["x-timestamp"] ?? "",
    });

    const payload = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(TuWebhookPayload))(
      rawBody,
    );

    return HttpServerResponse.jsonUnsafe(yield* handleTuWebhook(payload));
  },
  Effect.catchTags({
    InvalidTuWebhookSignature: () => Effect.succeed(HttpServerResponse.empty({ status: 401 })),
    TuWebhookTimestampExpired: () => Effect.succeed(HttpServerResponse.empty({ status: 401 })),
    TuOrderNotFound: () => Effect.succeed(HttpServerResponse.empty({ status: 404 })),
    SchemaError: () => Effect.succeed(HttpServerResponse.empty({ status: 400 })),
  }),
);
