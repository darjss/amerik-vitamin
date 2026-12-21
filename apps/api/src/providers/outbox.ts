import { TelegramUnavailable, WeSendUnavailable, MetaCapiUnavailable } from "@amerik/contracts";
import { claimOutbox, markFailed, markSent, schema } from "@amerik/db";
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

export const dispatchOutbox = Effect.fn("dispatchOutbox")(function* dispatchOutbox() {
  const telegram = yield* TelegramPort;
  const meta = yield* Effect.serviceOption(MetaCapiPort);
  const sms = yield* Effect.serviceOption(WeSendPort);

  const enabledKinds = schema.outboxKind.enumValues.filter((kind) =>
    Match.value(kind).pipe(
      Match.when("capi_purchase", () => Option.isSome(meta)),
      Match.whenOr("wesend_sms", "restock_waitlist", () => Option.isSome(sms)),
      Match.orElse(() => true),
    ),
  );

  const until = DateTime.toDateUtc(DateTime.add(yield* DateTime.now, { minutes: 4 }));
  const rows = yield* claimOutbox(until, 10, enabledKinds);

  const sent = yield* Effect.forEach(rows, (row) =>
    Effect.gen(function* sendRow() {
      const send = Match.value(row.kind).pipe(
        Match.when("capi_purchase", () =>
          Effect.fromOption(meta, () => new MetaCapiUnavailable({})).pipe(
            Effect.flatMap((port) => port.sendPurchase(row)),
          ),
        ),
        Match.whenOr("wesend_sms", "restock_waitlist", (kind) =>
          Effect.fromOption(sms, () => new WeSendUnavailable({})).pipe(
            Effect.flatMap((port) => port.sendSms({ ...row, kind })),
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
          "order_dispatched",
          "abandoned_pay_reminder",
          () => telegram.send(row.text),
        ),
        Match.exhaustive,
      );

      const result = yield* Effect.result(send);

      return yield* Result.match(result, {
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
      });
    }),
  );

  return { claimed: rows.length, sent: sent.filter(Boolean).length };
});
