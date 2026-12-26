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
  type TuDispatchRefused,
  type DeliveryZone,
  type OrderId,
  type TuDispatchRequest,
} from "@amerik/contracts";
import { TuDeliveryPort } from "@amerik/core";
import { Database, dieOnDatabaseError, notify, schema, transaction } from "@amerik/db";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import * as Config from "effect/Config";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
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
import { deliveryZoneOf } from "../domain/delivery-zone";
import { purgeCatalogCache } from "../http/edge-cache";
import { verifyHmacSha256 } from "../http/crypto";
import {
  deductOrderStockOnce,
  findDispatch,
  lockOrder,
  unansweredByTu,
  owed,
  requireShippable,
  setStatus,
} from "../domain/orders";

const { orders, deliveryDispatches } = schema;

const MAX_WEBHOOK_AGE_MS = 5 * 60 * 1000;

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

  const claim = Effect.fn("tu.claim")(
    function* claim(orderId: OrderId) {
      const order = yield* lockOrder(orderId);
      const orderNumber = order.number;
      const balance = yield* owed(order);
      yield* Effect.fail(new OrderUnpaidForTu({ orderId, orderNumber, owed: balance })).pipe(
        Effect.when(Effect.succeed(order.terms === "prepay" && balance > 0)),
      );

      const { phone, address, fingerprint, existing } = yield* findDispatch(order, "tu_delivery");
      const zone = deliveryZoneOf(order);

      const [cancelledByTu] = yield* db
        .select({ id: deliveryDispatches.id })
        .from(deliveryDispatches)
        .where(
          and(
            eq(deliveryDispatches.orderId, orderId),
            eq(deliveryDispatches.provider, "tu_delivery"),
            eq(deliveryDispatches.status, "cancelled"),
            isNotNull(deliveryDispatches.externalId),
          ),
        )
        .orderBy(desc(deliveryDispatches.createdAt))
        .limit(1);

      const request: TuDispatchRequest = {
        externalOrderNumber: `AU-${orderNumber}`,
        fingerprint:
          cancelledByTu === undefined ? fingerprint : `${fingerprint}|${cancelledByTu.id}`,
        zone,
        phone,
        address,
        getMoney: 0,
        note: order.notes ?? undefined,
      };

      const dispatch = yield* Option.match(existing, {
        onSome: (row) => Effect.succeed(row),
        onNone: () =>
          Effect.gen(function* reserve() {
            yield* requireShippable(order);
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
        idempotent: Option.isSome(existing),
      }).pipe(Effect.orDie);

      return { request, result };
    },
    (effect, orderId) => {
      const refuse = (reason: TuDispatchRefused["reason"]) =>
        Effect.succeed<TuDispatchRefused>({ orderId, status: "refused", reason });

      return effect.pipe(
        Effect.catchTags({
          OrderNotFound: refuse,
          WrongOrderStatus: refuse,
          OrderUnpaidForTu: refuse,
          TuZoneNotConfigured: refuse,
          IncompletePackingLines: refuse,
        }),
      );
    },
  );

  return yield* Effect.forEach([...new Set(ids)].toSorted(), claim);
}, transaction);

const awaitsShipping = ({ status }: typeof orders.$inferSelect) =>
  status === "new" || status === "paid" || status === "ready_to_pack";

const shipDispatch = Effect.fn("tu.shipDispatch")(function* shipDispatch(
  order: typeof orders.$inferSelect,
  actor: string,
) {
  const stockMoved = yield* deductOrderStockOnce(order, actor);
  yield* setStatus(order.id, "shipped", actor);

  return stockMoved;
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

  yield* shipDispatch(order, actor).pipe(
    Effect.when(Effect.succeed(pending && awaitsShipping(order))),
  );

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

const submit = Effect.fn("tu.submit")(function* submit(
  { request, result }: { request: TuDispatchRequest; result: TuDispatchResult },
  actor: string,
) {
  const client = yield* TuDeliveryPort;
  const response = yield* Effect.result(client.dispatchOrder(request));

  return yield* Result.match(response, {
    onFailure: (error) =>
      Effect.logWarning("TU dispatch pending", {
        dispatchId: result.dispatchId,
        error: error._tag,
      }).pipe(Effect.andThen(noteNoAnswer(result)), Effect.as(result)),
    onSuccess: ({ externalId }) => confirmDispatch(result, externalId, actor),
  });
});

export const dispatchTuBatch = Effect.fn("tu.dispatchBatch")(function* dispatchTuBatch(
  ids: ReadonlyArray<OrderId>,
  actor: string,
) {
  const claims = yield* claimBatch(ids);

  return yield* Effect.forEach(claims, (claim) =>
    Effect.gen(function* settle() {
      return "reason" in claim
        ? claim
        : claim.result.idempotent
          ? claim.result
          : yield* submit(claim, actor);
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

const HeardFromTu = Schema.Struct({ tuUpdatedAt: Schema.Int });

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

  const dispatches = yield* db
    .select()
    .from(deliveryDispatches)
    .where(eq(deliveryDispatches.orderId, order.id))
    .orderBy(desc(deliveryDispatches.createdAt))
    .for("update");

  const attempts = dispatches.filter((row) => row.provider === "tu_delivery");
  const externalId = payload.externalId ?? payload.orderId?.toString();

  const named =
    externalId === undefined
      ? undefined
      : (attempts.find((row) => row.externalId === externalId) ??
        attempts.find((row) => row.externalId === null));

  const dispatch = yield* Effect.fromOption(Option.fromNullishOr(named ?? attempts[0]), missing);

  const cancelled = payload.status === "cancelled";
  const delivered = payload.status === "delivered";
  const closed = dispatch.status === "cancelled";
  const revived = closed && !cancelled;
  const cancelledByTu = closed && dispatch.externalId !== null;

  const toldAt = DateTime.make(payload.updatedAt ?? "").pipe(Option.map(DateTime.toEpochMillis));

  const sinceLastHeard = Option.zipWith(
    toldAt,
    Schema.decodeUnknownOption(HeardFromTu)(dispatch.payload),
    (told, { tuUpdatedAt }) => told - tuUpdatedAt,
  );

  const older = Option.exists(sinceLastHeard, (elapsed) => elapsed < 0);
  const newer = Option.exists(sinceLastHeard, (elapsed) => elapsed > 0);

  const seen =
    older ||
    (cancelledByTu
      ? cancelled || !(delivered || newer)
      : !closed && progress.indexOf(dispatch.status) >= progress.indexOf(payload.status));

  const idempotent = seen || (order.status === "delivered" && !revived);

  const sentAnotherWay = dispatches.some(
    (row) => row.id !== dispatch.id && row.status !== "cancelled",
  );

  const ship = !idempotent && !cancelled && awaitsShipping(order);

  const stockMoved = yield* Effect.gen(function* advance() {
    const now = DateTime.toDateUtc(yield* DateTime.now);

    yield* db
      .update(deliveryDispatches)
      .set({
        status: payload.status,
        externalId: dispatch.externalId ?? externalId,
        fingerprint:
          cancelled && !closed ? `${dispatch.fingerprint}|${dispatch.id}` : dispatch.fingerprint,
        dispatchedAt: ship ? now : dispatch.dispatchedAt,
        deliveredAt: delivered ? now : dispatch.deliveredAt,
        payload: Option.match(toldAt, {
          onNone: () => dispatch.payload,
          onSome: (tuUpdatedAt) => Object.assign({}, dispatch.payload, { tuUpdatedAt }),
        }),
      })
      .where(eq(deliveryDispatches.id, dispatch.id));

    const moved = ship ? yield* shipDispatch(order, "tu_delivery_webhook") : false;
    yield* setStatus(order.id, "delivered", "tu_delivery_webhook").pipe(
      Effect.when(Effect.succeed(delivered && (ship || order.status === "shipped"))),
    );
    yield* setStatus(order.id, "ready_to_pack", "tu_delivery_webhook").pipe(
      Effect.when(
        Effect.succeed(cancelled && !closed && order.status === "shipped" && !sentAnotherWay),
      ),
    );

    const comment = payload.driverComment?.trim() ?? "";
    yield* notify(
      "bot_handoff",
      [
        `TU хүргэлтийг цуцаллаа: #${order.number}.`,
        comment === "" ? "" : `Жолооч: ${comment}.`,
        sentAnotherWay
          ? "Нөгөө илгээлт нь хэвээр байгаа."
          : "Захиалгыг дахин илгээх эсвэл цуцлана уу.",
      ]
        .filter((part) => part !== "")
        .join(" "),
    ).pipe(Effect.when(Effect.succeed(cancelled && !closed)));
    yield* notify(
      "bot_handoff",
      ship && !sentAnotherWay
        ? `TU #${order.number} захиалгыг авсан байна. Дахин бүү илгээгээрэй.`
        : `Анхаар: TU #${order.number} захиалгыг бас авсан байна, гэтэл энэ захиалга ${order.status === "cancelled" ? "цуцлагдсан" : "өөр замаар явсан"}. TU руу залгаж зогсооно уу.`,
    ).pipe(Effect.when(Effect.succeed(revived)));

    return moved;
  }).pipe(Effect.when(Effect.succeed(!idempotent)), Effect.map(Option.getOrElse(() => false)));

  return {
    ok: true,
    orderId: order.id,
    orderNumber: order.number,
    status: idempotent ? dispatch.status : payload.status,
    idempotent,
    stockMoved,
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

    const { stockMoved, ...handled } = yield* handleTuWebhook(payload);
    yield* purgeCatalogCache().pipe(Effect.when(Effect.succeed(stockMoved)));

    return HttpServerResponse.jsonUnsafe(handled);
  },
  Effect.catchTags({
    InvalidTuWebhookSignature: () => Effect.succeed(HttpServerResponse.empty({ status: 401 })),
    TuWebhookTimestampExpired: () => Effect.succeed(HttpServerResponse.empty({ status: 401 })),
    TuOrderNotFound: () => Effect.succeed(HttpServerResponse.empty({ status: 404 })),
    SchemaError: () => Effect.succeed(HttpServerResponse.empty({ status: 400 })),
  }),
);
