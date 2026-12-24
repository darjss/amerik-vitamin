import {
  AdMatch,
  MetaCapiUnavailable,
  OrderId,
  type OutboxId,
  TelegramUnavailable,
  WeSendUnavailable,
} from "@amerik/contracts";
import {
  claimOutbox,
  Database,
  dieOnDatabaseError,
  markFailed,
  markSent,
  schema,
  withdrawUnsent,
} from "@amerik/db";
import { and, eq, isNull, or, sum } from "drizzle-orm";
import * as Config from "effect/Config";
import { TelegramPort, MetaCapiPort, type OutboxMessage, WeSendPort } from "@amerik/core";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

export const tugrik = (amount: number) => `${amount.toLocaleString("en-US")}₮`;

export const telegramConfig = Config.all({
  token: Config.Redacted("TELEGRAM_ADMIN_BOT_TOKEN"),
  chatId: Config.String("TELEGRAM_ADMIN_CHAT_ID"),
});

const Sent = Schema.Struct({ ok: Schema.Literal(true) });

const make = Effect.fn("Telegram.make")(function* make(
  config: Effect.Success<typeof telegramConfig>,
) {
  const http = (yield* HttpClient.HttpClient).pipe(
    HttpClient.retryTransient({ schedule: Schedule.exponential("1 second"), times: 3 }),
    HttpClient.filterStatusOk,
  );

  const url = new URL(`https://api.telegram.org/bot${Redacted.value(config.token)}/sendMessage`)
    .href;

  const send = Effect.fn("Telegram.send")(
    function* send(text: string) {
      const response = yield* http.execute(
        HttpClientRequest.post(url).pipe(
          HttpClientRequest.bodyJsonUnsafe({ chat_id: config.chatId, text }),
        ),
      );

      yield* HttpClientResponse.schemaBodyJson(Sent)(response);
    },
    Effect.timeout("20 seconds"),

    Effect.catchReason(
      "HttpClientError",
      "StatusCodeError",
      ({ response }) => Effect.fail(new TelegramUnavailable({ status: response.status })),
      () => Effect.fail(new TelegramUnavailable({})),
    ),
    Effect.catchTags({
      SchemaError: () => Effect.fail(new TelegramUnavailable({})),
      TimeoutError: () => Effect.fail(new TelegramUnavailable({})),
    }),
    Effect.provideService(HttpClient.TracerDisabledWhen, () => true),
  );

  return { send };
});

export const telegramLayer = (config: Effect.Success<typeof telegramConfig>) =>
  Layer.effect(TelegramPort, make(config)).pipe(Layer.provide(FetchHttpClient.layer));

const SMS_KINDS = [
  "wesend_sms",
  "restock_waitlist",
  "order_dispatched",
  "abandoned_pay_reminder",
] as const;

const CUSTOMER_SMS_HOURS = 24;

const LATE_MESSAGE_HOURS = 7 * 24;

const REMINDER_OPENS_UB_MINUTE = 9 * 60;

const REMINDER_CLOSES_UB_MINUTE = 21 * 60 + 30;

export const ubMinuteOfDay = (now: DateTime.Utc) => {
  const { hour, minute } = DateTime.toPartsUtc(DateTime.add(now, { hours: 8 }));

  return hour * 60 + minute;
};

export const reminderHoursOpen = (now: DateTime.Utc) => {
  const ubMinute = ubMinuteOfDay(now);

  return ubMinute >= REMINDER_OPENS_UB_MINUTE && ubMinute < REMINDER_CLOSES_UB_MINUTE;
};

const NON_WESEND_LATIN_RE = /[^A-Za-z0-9 \n!"#$%&'()*+,\-./:;<=>?@_]/gu;

const sanitizeSmsLatin = (text: string) =>
  text
    .replaceAll(/[‘’]/gu, "'")
    .replaceAll(/[“”«»]/gu, '"')
    .replaceAll(/[–—]/gu, "-")
    .replaceAll("…", "...")
    .replaceAll("₮", "T")
    .replaceAll(NON_WESEND_LATIN_RE, " ")
    .replaceAll(/[ \t]+/gu, " ")
    .trim();

const SmsRecipientPayload = Schema.Struct({
  phone: Schema.optional(Schema.NullOr(Schema.String)),
  contact: Schema.optional(Schema.NullOr(Schema.String)),
  channel: Schema.optional(Schema.String),
});

const SmsDetails = Schema.Struct({
  deliveryDate: Schema.optional(Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u))),
  orderId: Schema.optional(OrderId),
  productSlug: Schema.optional(Schema.String),
  trackingOrderId: Schema.optional(OrderId),
});

export type SmsDetails = typeof SmsDetails.Type;

const smsDetailsOf = (payload: typeof schema.outbox.$inferSelect.payload) =>
  Option.getOrElse(Schema.decodeUnknownOption(SmsDetails)(payload), (): SmsDetails => ({}));

export const ubDate = (now: DateTime.Utc) =>
  DateTime.formatIsoDate(DateTime.add(now, { hours: 8 }));

const deliverySentence = (deliveryDate: string | undefined, today: string) =>
  deliveryDate === undefined || deliveryDate < today
    ? ""
    : `${deliveryDate.slice(5).replace("-", "/")}-nd hurgeltend garna.`;

export const nothingPaid = or(
  isNull(sum(schema.payments.amount)),
  eq(sum(schema.payments.amount), "0"),
);

const reminderStillDue = Effect.fn("outbox.reminderStillDue")(function* reminderStillDue(
  id: OutboxId,
  orderId: OrderId | undefined,
) {
  const db = yield* Database;
  const { orders, outbox, payments } = schema;

  const due =
    orderId === undefined
      ? []
      : yield* db
          .select({ id: outbox.id })
          .from(outbox)
          .innerJoin(orders, eq(orders.id, orderId))
          .leftJoin(payments, eq(payments.orderId, orders.id))
          .where(and(eq(outbox.id, id), isNull(outbox.sentAt), eq(orders.status, "new")))
          .groupBy(outbox.id)
          .having(nothingPaid);

  return due.length > 0;
}, dieOnDatabaseError);

const CapiPurchasePayload = Schema.Struct({
  value: Schema.Number,
  currency: Schema.String,
  adMatch: AdMatch,
});

const ZERNIO_PROFILE = "6abd490961cecfcbaa9ced50";

const ZERNIO_META_ADS_ACCOUNT = "6ad6f5bca61f0d363262dc34";

const ZernioEventsResult = Schema.Struct({
  destinations: Schema.Array(
    Schema.Struct({
      eventsSent: Schema.optional(Schema.Int),
      eventsSkipped: Schema.optional(Schema.Int),
    }),
  ),
});

const optionalSecret = (envKey: string) =>
  globalThis.__ALCHEMY_RUNTIME__
    ? Config.Redacted(envKey).pipe(Config.withDefault(Redacted.make("")))
    : Effect.succeed(Redacted.make(""));

export const wesendConfig = Effect.all({
  apiKey: optionalSecret("WESEND_API_KEY"),
});

export const metaCapiConfig = Effect.all({
  pixelId: Config.String("META_PIXEL_ID").pipe(Config.withDefault("")),
  apiKey: Config.Redacted("ZERNIO_CONVERSIONS_API_KEY").pipe(Config.withDefault(Redacted.make(""))),
});

const makeWeSend = Effect.fn("WeSend.make")(function* makeWeSend(
  config: Effect.Success<typeof wesendConfig>,
) {
  const apiKey = Redacted.value(config.apiKey).trim();

  const http = (yield* HttpClient.HttpClient).pipe(
    HttpClient.retryTransient({ schedule: Schedule.exponential("1 second"), times: 2 }),
    HttpClient.filterStatusOk,
  );

  const sendSms = Effect.fn("WeSend.sendSms")(
    function* sendSms(message: {
      readonly id: OutboxId;
      readonly kind: (typeof SMS_KINDS)[number];
      readonly text: string;
      readonly idempotencyKey: string | null;
      readonly payload: unknown;
    }) {
      const recipient = Schema.decodeUnknownOption(SmsRecipientPayload)(message.payload);

      const isNonSmsChannel =
        Option.isSome(recipient) &&
        recipient.value.channel !== undefined &&
        recipient.value.channel !== "wesend_sms";

      const rawTo = Option.match(recipient, {
        onNone: () => "",
        onSome: (value) => (value.phone ?? value.contact ?? "").trim(),
      });

      const shouldSkip = isNonSmsChannel || rawTo === "";

      yield* Effect.logInfo("wesend sms skipped", {
        kind: message.kind,
        outboxId: message.id,
        reason: isNonSmsChannel ? "non_sms_channel" : "missing_recipient",
      }).pipe(Effect.when(Effect.succeed(shouldSkip)));

      const bodyText = sanitizeSmsLatin(message.text);

      yield* Effect.gen(function* postSms() {
        const baseRequest = HttpClientRequest.post("https://api.wesend.mn/v1/sms").pipe(
          HttpClientRequest.bearerToken(apiKey),
          HttpClientRequest.setHeader("accept", "application/json"),
          HttpClientRequest.bodyJsonUnsafe({ to: rawTo, text: bodyText }),
        );

        const request =
          message.idempotencyKey === null
            ? baseRequest
            : HttpClientRequest.setHeader("idempotency-key", message.idempotencyKey)(baseRequest);

        yield* http.execute(request);
      }).pipe(Effect.when(Effect.succeed(!shouldSkip && bodyText !== "")));
    },
    Effect.timeout("15 seconds"),
    Effect.catchReason(
      "HttpClientError",
      "StatusCodeError",
      ({ response }) => Effect.fail(new WeSendUnavailable({ status: response.status })),
      () => Effect.fail(new WeSendUnavailable({})),
    ),
    Effect.catchTags({
      TimeoutError: () => Effect.fail(new WeSendUnavailable({})),
    }),
    Effect.provideService(HttpClient.TracerDisabledWhen, () => true),
  );

  return { sendSms };
});

export const wesendLayer = (config: Effect.Success<typeof wesendConfig>) =>
  Redacted.value(config.apiKey).trim() === ""
    ? Layer.empty
    : Layer.effect(WeSendPort, makeWeSend(config)).pipe(Layer.provide(FetchHttpClient.layer));

const makeMetaCapi = Effect.fn("MetaCapi.make")(function* makeMetaCapi(
  config: Effect.Success<typeof metaCapiConfig>,
  storeUrl: string,
) {
  const sourceUrl = new URL("/checkout", storeUrl).href;

  const http = (yield* HttpClient.HttpClient).pipe(
    HttpClient.retryTransient({ schedule: Schedule.exponential("1 second"), times: 2 }),
    HttpClient.filterStatusOk,
  );

  const postPurchase = Effect.fn("MetaCapi.postPurchase")(function* postPurchase(
    message: OutboxMessage,
    { value, currency, adMatch }: typeof CapiPurchasePayload.Type,
  ) {
    const response = yield* http.execute(
      HttpClientRequest.post("https://zernio.com/api/v1/events").pipe(
        HttpClientRequest.bearerToken(config.apiKey),
        HttpClientRequest.bodyJsonUnsafe({
          profileId: ZERNIO_PROFILE,
          mode: "sync",
          destinations: [
            { accountId: ZERNIO_META_ADS_ACCOUNT, destinationId: config.pixelId.trim() },
          ],
          events: [
            {
              eventName: "Purchase",
              eventTime: Math.floor(message.createdAt.getTime() / 1000),
              eventId: message.idempotencyKey ?? message.id,
              actionSource: "web",
              sourceUrl,
              value,
              currency,
              user: {
                ipAddress: adMatch.ipAddress,
                userAgent: adMatch.userAgent,
                clickIds: { fbp: adMatch.fbp, fbc: adMatch.fbc },
              },
            },
          ],
        }),
      ),
    );

    const result = yield* HttpClientResponse.schemaBodyJson(ZernioEventsResult)(response);

    yield* Effect.fail(new MetaCapiUnavailable({ status: response.status })).pipe(
      Effect.when(
        Effect.succeed(
          !result.destinations.some(
            ({ eventsSent = 0, eventsSkipped = 0 }) => eventsSent + eventsSkipped > 0,
          ),
        ),
      ),
    );
  });

  const sendPurchase = Effect.fn("MetaCapi.sendPurchase")(
    function* sendPurchase(message: OutboxMessage) {
      yield* Option.match(Schema.decodeUnknownOption(CapiPurchasePayload)(message.payload), {
        onNone: () =>
          Effect.logInfo("meta capi skipped", { outboxId: message.id, reason: "missing_payload" }),
        onSome: (purchase) => postPurchase(message, purchase),
      });
    },
    Effect.timeout("20 seconds"),
    Effect.catchReason(
      "HttpClientError",
      "StatusCodeError",
      ({ response }) => Effect.fail(new MetaCapiUnavailable({ status: response.status })),
      () => Effect.fail(new MetaCapiUnavailable({})),
    ),
    Effect.catchTags({
      SchemaError: () => Effect.fail(new MetaCapiUnavailable({})),
      TimeoutError: () => Effect.fail(new MetaCapiUnavailable({})),
    }),
    Effect.provideService(HttpClient.TracerDisabledWhen, () => true),
  );

  return { sendPurchase };
});

export const metaCapiLayer = (config: Effect.Success<typeof metaCapiConfig>, storeUrl: string) =>
  config.pixelId.trim() === "" || Redacted.value(config.apiKey).trim() === "" || storeUrl === ""
    ? Layer.empty
    : Layer.effect(MetaCapiPort, makeMetaCapi(config, storeUrl)).pipe(
        Layer.provide(FetchHttpClient.layer),
      );

export const dispatchOutbox = Effect.fn("dispatchOutbox")(function* dispatchOutbox(
  smsLink: (details: SmsDetails) => Effect.Effect<string> = () => Effect.succeed(""),
) {
  const telegram = yield* TelegramPort;
  const meta = yield* Effect.serviceOption(MetaCapiPort);
  const sms = yield* Effect.serviceOption(WeSendPort);

  const now = yield* DateTime.now;
  const hoursAgo = (hours: number) => DateTime.toDateUtc(DateTime.subtract(now, { hours }));

  const enabledKinds = schema.outboxKind.enumValues
    .filter((kind) =>
      Match.value(kind).pipe(
        Match.when("capi_purchase", () => Option.isSome(meta)),
        Match.when("abandoned_pay_reminder", () => Option.isSome(sms) && reminderHoursOpen(now)),
        Match.whenOr("wesend_sms", "restock_waitlist", "order_dispatched", () =>
          Option.isSome(sms),
        ),
        Match.orElse(() => true),
      ),
    )
    .map((kind) => ({
      kind,
      createdAfter: Match.value(kind).pipe(
        Match.whenOr("capi_purchase", "restock_waitlist", () => hoursAgo(LATE_MESSAGE_HOURS)),
        Match.whenOr("wesend_sms", "order_dispatched", "abandoned_pay_reminder", () =>
          hoursAgo(CUSTOMER_SMS_HOURS),
        ),
        Match.orElse(() => undefined),
      ),
    }));

  const until = DateTime.toDateUtc(DateTime.add(now, { minutes: 4 }));
  const rows = yield* claimOutbox(until, 10, enabledKinds);

  const sent = yield* Effect.forEach(rows, (row) =>
    Effect.gen(function* sendRow() {
      const details = smsDetailsOf(row.payload);

      const send = Match.value(row.kind).pipe(
        Match.when("capi_purchase", () =>
          Effect.fromOption(meta, () => new MetaCapiUnavailable({})).pipe(
            Effect.flatMap((port) => port.sendPurchase(row)),
          ),
        ),
        Match.whenOr(...SMS_KINDS, (kind) =>
          Effect.fromOption(sms, () => new WeSendUnavailable({})).pipe(
            Effect.flatMap((port) =>
              Effect.gen(function* sendCustomerSms() {
                const link = yield* smsLink(details);

                const delivery = deliverySentence(
                  details.deliveryDate,
                  ubDate(yield* DateTime.now),
                );

                const text = [row.text, delivery, link].filter((part) => part !== "").join(" ");

                yield* port.sendSms({ ...row, kind, text });
              }),
            ),
          ),
        ),
        Match.whenOr(
          "order_placed",
          "order_paid",
          "unmatched_transfer",
          "oversold",
          "packing_shortage",
          "iphone_heartbeat_alert",
          "daily_digest",
          "bot_handoff",
          "messenger_order_created",
          () => telegram.send(row.text),
        ),
        Match.exhaustive,
      );

      const due =
        row.kind !== "abandoned_pay_reminder" || (yield* reminderStillDue(row.id, details.orderId));

      const deliver = Effect.flatMap(
        Effect.result(send),
        Result.match({
          onSuccess: () => markSent(row.id).pipe(Effect.as(true)),
          onFailure: (error) =>
            markFailed(row.id).pipe(
              Effect.andThen(
                Effect.logWarning("outbox send failed", {
                  kind: row.kind,
                  provider: error._tag,
                  status: error.status,
                }),
              ),
              Effect.as(false),
            ),
        }),
      );

      return yield* due ? deliver : withdrawUnsent(row.idempotencyKey ?? "").pipe(Effect.as(false));
    }),
  );

  return { claimed: rows.length, sent: sent.filter(Boolean).length };
});
