import type { OutboxId } from "@amerik/contracts";
import { claimOutbox, markFailed, markSent } from "@amerik/db";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

/** `125000` as `125,000₮`, the way mom writes amounts. */
export const tugrik = (amount: number) => `${amount.toLocaleString("en-US")}₮`;

/** The admin bot posts to one chat: mom's and the owner's. Never a customer. */
export const telegramConfig = Config.all({
  token: Config.Redacted("TELEGRAM_ADMIN_BOT_TOKEN"),
  chatId: Config.String("TELEGRAM_ADMIN_CHAT_ID"),
});

/** Telegram refused or never answered. `status` is absent when no response came back. */
export class TelegramUnavailable extends Data.TaggedError("TelegramUnavailable")<{
  readonly status?: number;
}> {}

const Sent = Schema.Struct({ ok: Schema.Literal(true) });

const make = Effect.fn("Telegram.make")(function* make(
  config: Effect.Success<typeof telegramConfig>,
) {
  // Retries only what Telegram rejected (429, 5xx) or never received (a
  // transport error). A timeout may have delivered, so it is not retried here.
  const http = (yield* HttpClient.HttpClient).pipe(
    HttpClient.retryTransient({ schedule: Schedule.exponential("1 second"), times: 3 }),
    HttpClient.filterStatusOk,
  );

  // The bot token is part of the URL, so the request never reaches a log or a span.
  const url = `https://api.telegram.org/bot${Redacted.value(config.token)}/sendMessage`;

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
    // The failures carry the request, and with it the token. Only the status leaves.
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

export class Telegram extends Context.Service<Telegram, Effect.Success<ReturnType<typeof make>>>()(
  "amerik/Telegram",
) {
  static readonly layer = (config: Effect.Success<typeof telegramConfig>) =>
    Layer.effect(Telegram, make(config)).pipe(Layer.provide(FetchHttpClient.layer));
}

export class MetaCapiSink extends Context.Service<
  MetaCapiSink,
  {
    readonly sendPurchase: (payload: {
      readonly id: OutboxId;
      readonly text: string;
      readonly idempotencyKey: string | null;
      readonly payload: unknown;
    }) => Effect.Effect<void, TelegramUnavailable>;
  }
>()("amerik/MetaCapiSink") {
  static readonly noopLayer = Layer.succeed(MetaCapiSink, {
    sendPurchase: (row) => Effect.logInfo("capi_purchase sink noop (unconfigured)", { id: row.id }),
  });
}

export class WeSendSink extends Context.Service<
  WeSendSink,
  {
    readonly sendSms: (payload: {
      readonly id: OutboxId;
      readonly kind: "wesend_sms" | "restock_waitlist";
      readonly text: string;
      readonly idempotencyKey: string | null;
      readonly payload: unknown;
    }) => Effect.Effect<void, TelegramUnavailable>;
  }
>()("amerik/WeSendSink") {
  static readonly noopLayer = Layer.succeed(WeSendSink, {
    sendSms: (row) =>
      Effect.logInfo("wesend sink noop (unconfigured)", { id: row.id, kind: row.kind }),
  });
}

/** Rows one run claims. Ten sends of at most 20 seconds each fit inside the lease. */
const BATCH = 10;

/** Under the 5-minute cron, so rows a failed run left claimed are free again by the next one. */
const LEASE_MINUTES = 4;

/**
 * Dispatches pending outbox rows by kind, oldest first, and marks each sent.
 * At least once: a row is resent only if the Worker dies between the sink's
 * answer and `markSent`. When a sink fails the run stops, and the rest wait
 * out their lease for the next run.
 */
export const dispatchOutbox = Effect.fn("dispatchOutbox")(function* dispatchOutbox() {
  const telegram = yield* Telegram;
  const metaCapi = yield* MetaCapiSink;
  const weSend = yield* WeSendSink;
  const until = DateTime.add(yield* DateTime.now, { minutes: LEASE_MINUTES });
  const rows = yield* claimOutbox(DateTime.toDateUtc(until), BATCH);
  let sent = 0;

  for (const row of rows) {
    const sendEffect =
      row.kind === "capi_purchase"
        ? metaCapi.sendPurchase(row)
        : row.kind === "wesend_sms" || row.kind === "restock_waitlist"
          ? weSend.sendSms({ ...row, kind: row.kind })
          : telegram.send(row.text);

    const result = yield* Effect.result(sendEffect);

    if (Result.isFailure(result)) {
      yield* markFailed(row.id);
      yield* Effect.logWarning("outbox send failed", {
        kind: row.kind,
        status: result.failure.status,
      });
      break;
    }

    yield* markSent(row.id);
    sent += 1;
  }

  return { claimed: rows.length, sent };
});
