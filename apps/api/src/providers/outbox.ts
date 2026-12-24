import {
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
import { TelegramPort, MetaCapiPort, WeSendPort } from "@amerik/core";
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
  enabled: Config.Boolean("TELEGRAM_ALERTS_ENABLED").pipe(Config.withDefault(false)),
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
  config.enabled
    ? Layer.effect(TelegramPort, make(config)).pipe(Layer.provide(FetchHttpClient.layer))
    : Layer.empty;

const SMS_KINDS = [
  "wesend_sms",
  "restock_waitlist",
  "order_dispatched",
  "abandoned_pay_reminder",
] as const;

const CUSTOMER_SMS_HOURS = 24;

const TELEGRAM_ALERT_HOURS = 24;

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
  orderId: Schema.optional(Schema.String),
  orderNumber: Schema.optional(Schema.Union([Schema.String, Schema.Number])),
  value: Schema.Number,
  currency: Schema.optional(Schema.String),
});

const optionalSecret = (envKey: string) =>
  globalThis.__ALCHEMY_RUNTIME__
    ? Config.Redacted(envKey).pipe(Config.withDefault(Redacted.make("")))
    : Effect.succeed(Redacted.make(""));

const optionalString = (envKey: string) =>
  globalThis.__ALCHEMY_RUNTIME__
    ? Config.String(envKey).pipe(Config.withDefault(""))
    : Effect.succeed("");

export const wesendConfig = Effect.all({
  apiKey: optionalSecret("WESEND_API_KEY"),
});

export const metaCapiConfig = Effect.all({
  pixelId: optionalString("META_PIXEL_ID"),
  accessToken: optionalSecret("META_CAPI_TOKEN"),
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
) {
  const pixelId = config.pixelId.trim();
  const accessToken = Redacted.value(config.accessToken).trim();

  const http = (yield* HttpClient.HttpClient).pipe(
    HttpClient.retryTransient({ schedule: Schedule.exponential("1 second"), times: 2 }),
    HttpClient.filterStatusOk,
  );

  const sendPurchase = Effect.fn("MetaCapi.sendPurchase")(
    function* sendPurchase(message: {
      readonly id: OutboxId;
      readonly text: string;
      readonly idempotencyKey: string | null;
      readonly payload: unknown;
      readonly createdAt: Date;
    }) {
      const parsed = Schema.decodeUnknownOption(CapiPurchasePayload)(message.payload);

      yield* Effect.logInfo("meta capi skipped", {
        outboxId: message.id,
        reason: "missing_payload",
      }).pipe(Effect.when(Effect.succeed(Option.isNone(parsed))));

      const eventTime = Math.floor(message.createdAt.getTime() / 1000);

      yield* Option.match(parsed, {
        onNone: () => Effect.void,
        onSome: (data) =>
          http
            .execute(
              HttpClientRequest.post(
                `https://graph.facebook.com/v21.0/${encodeURIComponent(pixelId)}/events`,
              ).pipe(
                HttpClientRequest.bodyJsonUnsafe({
                  access_token: accessToken,
                  data: [
                    {
                      event_name: "Purchase",
                      event_time: eventTime,
                      event_id: message.idempotencyKey ?? message.id,
                      action_source: "website",
                      custom_data: {
                        currency: data.currency ?? "MNT",
                        value: data.value,
                        order_id: data.orderId ?? String(data.orderNumber ?? message.id),
                      },
                    },
                  ],
                }),
              ),
            )
            .pipe(Effect.asVoid),
      });
    },
    Effect.timeout("15 seconds"),
    Effect.catchReason(
      "HttpClientError",
      "StatusCodeError",
      ({ response }) => Effect.fail(new MetaCapiUnavailable({ status: response.status })),
      () => Effect.fail(new MetaCapiUnavailable({})),
    ),
    Effect.catchTags({
      TimeoutError: () => Effect.fail(new MetaCapiUnavailable({})),
    }),
    Effect.provideService(HttpClient.TracerDisabledWhen, () => true),
  );

  return { sendPurchase };
});

export const metaCapiLayer = (config: Effect.Success<typeof metaCapiConfig>) =>
  config.pixelId.trim() === "" || Redacted.value(config.accessToken).trim() === ""
    ? Layer.empty
    : Layer.effect(MetaCapiPort, makeMetaCapi(config)).pipe(Layer.provide(FetchHttpClient.layer));

export const dispatchOutbox = Effect.fn("dispatchOutbox")(function* dispatchOutbox(
  smsLink: (details: SmsDetails) => Effect.Effect<string> = () => Effect.succeed(""),
) {
  const telegram = yield* Effect.serviceOption(TelegramPort);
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
        Match.orElse(() => Option.isSome(telegram)),
      ),
    )
    .map((kind) => ({
      kind,
      createdAfter: Match.value(kind).pipe(
        Match.whenOr("capi_purchase", "restock_waitlist", () => hoursAgo(LATE_MESSAGE_HOURS)),
        Match.whenOr("wesend_sms", "order_dispatched", "abandoned_pay_reminder", () =>
          hoursAgo(CUSTOMER_SMS_HOURS),
        ),
        Match.orElse(() => hoursAgo(TELEGRAM_ALERT_HOURS)),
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
          () =>
            Effect.fromOption(telegram, () => new TelegramUnavailable({})).pipe(
              Effect.flatMap((port) => port.send(row.text)),
            ),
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
