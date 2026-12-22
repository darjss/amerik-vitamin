import {
  DeviceHeartbeatIncoming,
  KhanBankCreditId,
  KhanCreditUnavailable,
  KhanSmsIncoming,
  newId,
  OrderId,
} from "@amerik/contracts";
import { decideKhanMatch } from "@amerik/core";
import { Database, dieOnDatabaseError, notify, schema, transaction } from "@amerik/db";
import { and, eq, desc, isNull } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { HttpServerRequest, HttpServerResponse } from "effect/http";

import { sha256Hex } from "../http/crypto";
import { creditTarget, matchesAccount } from "../domain/khan-credit";
import { loadStoreConfig } from "../domain/store";
import * as Match from "effect/Match";
import { lockOrder, recordPaymentInTx, paidSum } from "../domain/orders";
import { tugrik } from "./outbox";

const { orders, payments } = schema;

const { deviceHeartbeats, khanBankCredits } = schema;

const IPHONE_DEVICE_KEY = "khan-sms-iphone";

const HEARTBEAT_SILENCE_HOURS = 2;

const UB_ALERT_START_HOUR = 9;

const UB_ALERT_END_HOUR = 22;

export interface DeviceHeartbeatMeta {
  readonly batteryPct?: number;
  readonly appVersion?: string;
}

const verifyKhanSmsSecret = (expected: string, provided: string | undefined): boolean => {
  const encoder = new TextEncoder();
  const a = encoder.encode(expected);
  const b = encoder.encode(provided ?? "");
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;

  for (let i = 0; i < len; i += 1) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }

  return expected.length > 0 && diff === 0;
};

export interface ParsedKhanSms {
  readonly account: string;
  readonly amount: number;
  readonly description: string;
  readonly senderName: string | null;
}

const ACCOUNT_PATTERN = /(?:Dans|Данс|Account|Acct)[:\s#-]*([0-9*]{4,24})/iu;

const AMOUNT_PATTERN = /(?:Orlogo|Орлого|Credit)[:\s+]*([0-9][0-9,\s]*(?:\.[0-9]{1,2})?)/iu;

const DESCRIPTION_PATTERN = /(?:Utga|Утга|Desc(?:ription)?)\s*:\s*([^\n\r]+)/iu;

const SENDER_PATTERN = /(?:Shiljuulegch|Шилжүүлэгч|From)\s*:\s*([^\n\r]+)/iu;

const DEBIT_PATTERN = /(?:Zarlaga|Зарлага|Debit)[:\s-]*/iu;

const parseKhanCreditSms = (rawSms: string): ParsedKhanSms | null => {
  const accountMatch = ACCOUNT_PATTERN.exec(rawSms);
  const amountMatch = AMOUNT_PATTERN.exec(rawSms);

  const amount = Number(amountMatch?.[1]?.replace(/[,\s]/gu, ""));
  const account = accountMatch?.[1];

  return account && Number.isSafeInteger(amount) && amount > 0
    ? {
        amount,
        account,
        description: DESCRIPTION_PATTERN.exec(rawSms)?.[1]?.trim() ?? "",
        senderName: SENDER_PATTERN.exec(rawSms)?.[1]?.trim() ?? null,
      }
    : null;
};

const classifyIgnoredReason = (rawSms: string): string => {
  const hasAccount = ACCOUNT_PATTERN.test(rawSms);
  const amountMatch = AMOUNT_PATTERN.exec(rawSms);
  const hasDebit = DEBIT_PATTERN.test(rawSms);
  const amountText = amountMatch?.[1]?.replace(/[,\s]/gu, "");
  const amount = Number(amountText);

  return hasDebit && amountMatch === null
    ? "outgoing_debit"
    : amountText !== undefined && Number.isFinite(amount) && !Number.isInteger(amount)
      ? "fractional_credit"
      : hasAccount && amountMatch === null
        ? "missing_amount"
        : "unparsed_format";
};

const logIgnoredSms = (
  reason: string,
  rawSms: string,
  meta?: Readonly<Record<string, string | number | null>>,
) =>
  Effect.logWarning("khan-sms ignored", {
    reason,
    length: rawSms.length,
    snippet: rawSms.replace(/\s+/gu, " ").trim().slice(0, 80),
    ...meta,
  }).pipe(Effect.as({ status: "ignored", reason }));

const applyCredit = Effect.fn("khan.applyCredit")(function* applyCredit(
  order: typeof orders.$inferSelect,
  credit: typeof khanBankCredits.$inferSelect,
  actor: string,
  automatic: boolean,
) {
  const db = yield* Database;

  const manual = yield* db
    .select({ id: payments.id })
    .from(payments)
    .where(
      and(
        eq(payments.orderId, order.id),
        eq(payments.method, "transfer"),
        isNull(payments.providerRef),
        eq(payments.amount, credit.amount),
      ),
    )
    .orderBy(payments.id)
    .for("update");

  const remaining = order.total - (yield* paidSum(order.id));

  const decision = decideKhanMatch(
    credit.amount,
    automatic ? remaining : credit.amount,
    manual.map((row) => row.id),
  );

  const providerRef = `khan:${credit.sha256}`;

  const result = yield* Match.value(decision).pipe(
    Match.when({ kind: "attach" }, ({ paymentId }) =>
      db
        .update(payments)
        .set({ providerRef })
        .where(eq(payments.id, paymentId))
        .pipe(Effect.as({ paymentId, attachedToManual: true })),
    ),
    Match.when({ kind: "record" }, () =>
      recordPaymentInTx(
        order,
        { amount: credit.amount, method: "transfer", providerRef },
        actor,
      ).pipe(Effect.map(({ paymentId }) => ({ paymentId, attachedToManual: false }))),
    ),
    Match.when({ kind: "unmatched" }, () => Effect.succeed(undefined)),
    Match.exhaustive,
  );

  yield* result === undefined
    ? Effect.void
    : db
        .update(khanBankCredits)
        .set({ paymentId: result.paymentId, matchedOrderId: order.id })
        .where(eq(khanBankCredits.id, credit.id));

  return result;
});

const autoMatch = Effect.fn("khan.autoMatch")(function* autoMatch(
  credit: typeof khanBankCredits.$inferSelect,
  config: typeof schema.storeConfig.$inferSelect,
) {
  const target = yield* creditTarget(credit, config);

  return yield* Option.match(Option.fromNullishOr(target), {
    onNone: () => Effect.succeed(undefined),
    onSome: (orderId) =>
      Effect.gen(function* revalidate() {
        const order = yield* lockOrder(orderId);
        const confirmed = yield* creditTarget(credit, config);

        const result =
          confirmed === orderId ? yield* applyCredit(order, credit, "khan-sms", true) : undefined;

        return result === undefined ? undefined : { orderId, ...result };
      }),
  });
});

export const ingestKhanSms = Effect.fn("ingestKhanSms")(function* ingestKhanSms(
  input: KhanSmsIncoming,
) {
  const db = yield* Database;
  const config = yield* loadStoreConfig();
  const parsed = parseKhanCreditSms(input.rawSms);

  const timestamp =
    input.happenedAt === undefined
      ? Option.some(yield* DateTime.now)
      : DateTime.make(input.happenedAt);

  return yield* Match.value(parsed).pipe(
    Match.when(null, () => logIgnoredSms(classifyIgnoredReason(input.rawSms), input.rawSms)),
    Match.when(
      (row) => !matchesAccount(row.account, config.khanAccount),
      (row) => logIgnoredSms("wrong_account", input.rawSms, { account: row.account }),
    ),
    Match.orElse((row) =>
      Option.match(timestamp, {
        onNone: () =>
          logIgnoredSms("invalid_time", input.rawSms, { happenedAt: input.happenedAt ?? null }),
        onSome: (time) =>
          Effect.gen(function* ingest() {
            const sha256 = yield* sha256Hex(input.rawSms.trim());
            const creditId = yield* newId(KhanBankCreditId);

            const [inserted] = yield* db
              .insert(khanBankCredits)
              .values({
                ...row,
                id: creditId,
                sha256,
                rawSms: input.rawSms,
                happenedAt: DateTime.toDateUtc(time),
                receivedAt: DateTime.toDateUtc(yield* DateTime.now),
              })
              .onConflictDoNothing({ target: khanBankCredits.sha256 })
              .returning();

            return yield* Option.match(Option.fromNullishOr(inserted), {
              onNone: () => Effect.succeed({ status: "duplicate", sha256 }),
              onSome: (credit) =>
                Effect.gen(function* process() {
                  const matched = yield* autoMatch(credit, config);
                  yield* notify(
                    "unmatched_transfer",
                    `Таараагүй шилжүүлэг (${config.khanAccount}): ${tugrik(row.amount)} — ${row.description}`,
                    {
                      idempotencyKey: `unmatched_khan:${sha256}`,
                      payload: {
                        creditId,
                        sha256,
                        amount: row.amount,
                        description: row.description,
                      },
                    },
                  ).pipe(Effect.when(Effect.succeed(matched === undefined)));

                  return matched === undefined
                    ? { status: "unmatched", creditId, sha256 }
                    : { status: "matched", creditId, sha256, ...matched };
                }),
            });
          }),
      }),
    ),
  );
}, transaction);

export const listUnmatchedKhanCredits = Effect.fn("listUnmatchedKhanCredits")(
  function* listUnmatchedKhanCredits() {
    const db = yield* Database;

    const { id, amount, account, senderName, description, happenedAt, receivedAt } =
      khanBankCredits;

    return yield* db
      .select({ id, amount, account, senderName, description, happenedAt, receivedAt })
      .from(khanBankCredits)
      .where(isNull(khanBankCredits.paymentId))
      .orderBy(desc(happenedAt));
  },
  dieOnDatabaseError,
);

export const assignKhanCredit = Effect.fn("assignKhanCredit")(function* assignKhanCredit(
  creditId: KhanBankCreditId,
  orderId: OrderId,
  actor: string,
) {
  const db = yield* Database;
  const order = yield* lockOrder(orderId);

  const [row] = yield* db
    .select()
    .from(khanBankCredits)
    .where(and(eq(khanBankCredits.id, creditId), isNull(khanBankCredits.paymentId)))
    .for("update");

  const unavailable = () => new KhanCreditUnavailable({ creditId });
  const credit = yield* Effect.fromOption(Option.fromNullishOr(row), unavailable);

  return yield* Effect.fromOption(
    Option.fromNullishOr(yield* applyCredit(order, credit, actor, false)),
    unavailable,
  );
}, transaction);

export const recordDeviceHeartbeat = Effect.fn("recordDeviceHeartbeat")(
  function* recordDeviceHeartbeat(deviceKey: string, meta?: DeviceHeartbeatMeta) {
    const db = yield* Database;
    const now = DateTime.toDateUtc(yield* DateTime.now);

    yield* db
      .insert(deviceHeartbeats)
      .values({ deviceKey, lastSeenAt: now, meta: meta ?? null })
      .onConflictDoUpdate({
        target: deviceHeartbeats.deviceKey,
        set: { lastSeenAt: now, meta: meta ?? null },
      });

    return { deviceKey, lastSeenAt: now };
  },
  dieOnDatabaseError,
);

export const checkIphoneHeartbeat = Effect.fn("checkIphoneHeartbeat")(
  function* checkIphoneHeartbeat() {
    const db = yield* Database;
    const nowDt = yield* DateTime.now;
    const ubHour = DateTime.toPartsUtc(DateTime.add(nowDt, { hours: 8 })).hour;

    const [row] = yield* db
      .select()
      .from(deviceHeartbeats)
      .where(eq(deviceHeartbeats.deviceKey, IPHONE_DEVICE_KEY));

    const cutoff = DateTime.toDateUtc(DateTime.subtract(nowDt, { hours: HEARTBEAT_SILENCE_HOURS }));

    return yield* Match.value(ubHour).pipe(
      Match.when(
        (hour) => hour < UB_ALERT_START_HOUR || hour >= UB_ALERT_END_HOUR,
        () => Effect.succeed({ alerted: false, reason: "outside_hours" }),
      ),
      Match.when(
        () => row !== undefined && row.lastSeenAt > cutoff,
        () => Effect.succeed({ alerted: false, reason: "healthy" }),
      ),
      Match.when(
        () => row?.lastAlertAt != null && row.lastAlertAt > cutoff,
        () => Effect.succeed({ alerted: false, reason: "cooldown" }),
      ),
      Match.orElse(() =>
        Effect.gen(function* alert() {
          const nowDate = DateTime.toDateUtc(nowDt);

          yield* notify(
            "iphone_heartbeat_alert",
            "iPhone SMS дамжуулагч 2+ цаг хариу өгсөнгүй. Төхөөрөмжийг шалгана уу.",
            {
              idempotencyKey: `iphone_heartbeat:${DateTime.formatIso(DateTime.startOf(nowDt, "hour"))}`,
              payload: {
                deviceKey: IPHONE_DEVICE_KEY,
                lastSeenAt: row?.lastSeenAt.toISOString() ?? null,
              },
            },
          );

          yield* db
            .insert(deviceHeartbeats)
            .values({
              deviceKey: IPHONE_DEVICE_KEY,
              lastSeenAt: row?.lastSeenAt ?? cutoff,
              lastAlertAt: nowDate,
            })
            .onConflictDoUpdate({
              target: deviceHeartbeats.deviceKey,
              set: { lastAlertAt: nowDate },
            });

          return { alerted: true };
        }),
      ),
    );
  },
  dieOnDatabaseError,
);

const unauthorized = Effect.succeed(
  HttpServerResponse.jsonUnsafe({ ok: false, error: "unauthorized" }, { status: 401 }),
);

const authorizeRequest = (expectedSecret: string) =>
  Effect.gen(function* checkHeader() {
    const req = yield* HttpServerRequest.HttpServerRequest;
    const provided = req.headers["x-khan-sms-secret"];

    return verifyKhanSmsSecret(expectedSecret, provided);
  });

export const khanSmsRoute = Effect.fn("khanSmsRoute")(
  function* khanSmsRoute(secret: Redacted.Redacted<string>) {
    const authorized = yield* authorizeRequest(Redacted.value(secret));

    return yield* authorized
      ? Effect.gen(function* authorizedSms() {
          const body = yield* HttpServerRequest.schemaBodyJson(KhanSmsIncoming);
          const result = yield* ingestKhanSms(body);

          return HttpServerResponse.jsonUnsafe({ ok: true, ...result });
        })
      : unauthorized;
  },
  Effect.catchTags({
    OrderNotFound: () => Effect.succeed(HttpServerResponse.empty({ status: 409 })),
    PaymentConflict: () => Effect.succeed(HttpServerResponse.empty({ status: 409 })),
    RefundExceedsPaid: () => Effect.succeed(HttpServerResponse.empty({ status: 409 })),
  }),
  Effect.catchTag("SchemaError", () =>
    Effect.succeed(
      HttpServerResponse.jsonUnsafe({ ok: false, error: "bad_request" }, { status: 400 }),
    ),
  ),
);

export const khanHeartbeatRoute = Effect.fn("khanHeartbeatRoute")(function* khanHeartbeatRoute(
  secret: Redacted.Redacted<string>,
) {
  const authorized = yield* authorizeRequest(Redacted.value(secret));

  return yield* authorized
    ? Effect.gen(function* authorizedHeartbeat() {
        const body = yield* HttpServerRequest.schemaBodyJson(
          Schema.Union([DeviceHeartbeatIncoming, Schema.Undefined]),
        ).pipe(Effect.catchTag("SchemaError", () => Effect.succeed(undefined)));

        const deviceKey = body?.deviceKey ?? IPHONE_DEVICE_KEY;

        const recorded = yield* recordDeviceHeartbeat(deviceKey, {
          batteryPct: body?.batteryPct,
          appVersion: body?.appVersion,
        });

        return HttpServerResponse.jsonUnsafe({
          ok: true,
          deviceKey: recorded.deviceKey,
          lastSeenAt: recorded.lastSeenAt.toISOString(),
        });
      })
    : unauthorized;
});
