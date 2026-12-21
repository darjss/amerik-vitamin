import {
  DeviceHeartbeatIncoming,
  KhanBankCreditId,
  KhanCreditUnavailable,
  KhanSmsIncoming,
  newId,
  OrderId,
  OrderNotFound,
} from "@amerik/contracts";
import { hasStandaloneToken } from "@amerik/core";
import { Database, dieOnDatabaseError, notify, schema, schemaV22, transaction } from "@amerik/db";
import { and, eq, gte, inArray, isNull, lte, sum } from "drizzle-orm";
import * as Config from "effect/Config";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { HttpServerRequest, HttpServerResponse } from "effect/http";

import { recordPayment } from "./orders";
import { tugrik } from "./outbox";

const { customers, orders, payments, storeConfig } = schema;

const { deviceHeartbeats, khanBankCredits } = schemaV22;

const IPHONE_DEVICE_KEY = "khan-sms-iphone";

const SMS_WINDOW_BEFORE_DAYS = 14;

const SMS_WINDOW_AFTER_MINUTES = 10;

const HEARTBEAT_SILENCE_HOURS = 2;

const UB_ALERT_START_HOUR = 9;

const UB_ALERT_END_HOUR = 22;

export interface DeviceHeartbeatMeta {
  readonly batteryPct?: number;
  readonly appVersion?: string;
}

export const khanSmsConfig = Config.all({
  secret: Config.Redacted("KHAN_SMS_SECRET"),
});

/** Constant-time byte comparison safe for Workers and Node. */
const verifyKhanSmsSecret = (expected: string, provided: string | undefined): boolean => {
  if (provided === undefined || expected.length === 0) return false;

  const encoder = new TextEncoder();
  const a = encoder.encode(expected);
  const b = encoder.encode(provided);
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;

  for (let i = 0; i < len; i += 1) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }

  return diff === 0;
};

/** SHA-256 hex digest using Web Crypto. */
export const sha256Hex = (input: string) =>
  Effect.promise(async () => {
    const data = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest("SHA-256", data);

    return Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  });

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

/** Parses Mongolian or English forwarded Khan Bank credit SMS text. */
const parseKhanCreditSms = (rawSms: string): ParsedKhanSms | null => {
  const accountMatch = ACCOUNT_PATTERN.exec(rawSms);
  const amountMatch = AMOUNT_PATTERN.exec(rawSms);

  if (!accountMatch?.[1] || !amountMatch?.[1]) return null;

  const normalizedAmount = Number(amountMatch[1].replace(/[,\s]/gu, ""));

  if (!Number.isFinite(normalizedAmount) || normalizedAmount <= 0) return null;

  if (!Number.isInteger(normalizedAmount)) return null;

  const description = DESCRIPTION_PATTERN.exec(rawSms)?.[1]?.trim() ?? rawSms.trim();
  const senderName = SENDER_PATTERN.exec(rawSms)?.[1]?.trim() ?? null;

  return {
    account: accountMatch[1].trim(),
    amount: normalizedAmount,
    description,
    senderName,
  };
};

const digitsOnly = (value: string) => value.replace(/[^0-9]/gu, "");

const matchesConfiguredAccount = (parsedAccount: string, configuredAccount: string): boolean => {
  const parsed = digitsOnly(parsedAccount);
  const configured = digitsOnly(configuredAccount);

  if (parsed.length === 0 || configured.length === 0) return false;

  return parsed === configured || parsed.endsWith(configured) || configured.endsWith(parsed);
};

const loadStoreConfig = Effect.fn("loadStoreConfig")(function* loadStoreConfig() {
  const db = yield* Database;
  const [row] = yield* db.select().from(storeConfig).where(eq(storeConfig.id, 1));

  if (row === undefined) return yield* Effect.die("shop.store_config row 1 is missing");

  return row;
});

const parseHappenedAt = (raw: string | undefined) =>
  Effect.gen(function* parseTime() {
    if (raw !== undefined) {
      const parsed = DateTime.make(raw);

      if (Option.isSome(parsed)) return parsed.value;
    }

    return yield* DateTime.now;
  });

const recordPaymentForCredit = Effect.fn("recordPaymentForCredit")(function* recordPaymentForCredit(
  orderId: OrderId,
  amount: number,
  sha256: string,
  actor: string,
) {
  return yield* recordPayment(
    { orderId, amount, method: "transfer", providerRef: `khan:${sha256}` },
    actor,
  ).pipe(
    Effect.catchTags({
      OrderNotFound: Effect.die,
      PaymentConflict: Effect.die,
      RefundExceedsPaid: Effect.die,
    }),
  );
});

const attachManualTransfer = Effect.fn("attachManualTransfer")(function* attachManualTransfer(
  creditId: KhanBankCreditId,
  orderId: OrderId,
  manualPaymentId: typeof payments.$inferSelect.id,
  sha256: string,
) {
  const db = yield* Database;

  yield* db
    .update(payments)
    .set({ providerRef: `khan:${sha256}` })
    .where(eq(payments.id, manualPaymentId));

  yield* db
    .update(khanBankCredits)
    .set({ paymentId: manualPaymentId, matchedOrderId: orderId })
    .where(eq(khanBankCredits.id, creditId));
});

/** Ingests one forwarded Khan Bank SMS, deduplicating by SHA-256 and auto-matching strictly. */
export const ingestKhanSms = Effect.fn("ingestKhanSms")(function* ingestKhanSms(
  input: KhanSmsIncoming,
) {
  const db = yield* Database;
  const config = yield* loadStoreConfig();
  const parsed = parseKhanCreditSms(input.rawSms);

  if (parsed === null) {
    return { status: "ignored" as const, reason: "unparseable" as const };
  }

  if (!matchesConfiguredAccount(parsed.account, config.khanAccount)) {
    return { status: "ignored" as const, reason: "wrong_account" as const };
  }

  const sha256 = yield* sha256Hex(input.rawSms.trim());
  const happenedAtDt = yield* parseHappenedAt(input.happenedAt);
  const happenedAt = DateTime.toDateUtc(happenedAtDt);
  const receivedAt = DateTime.toDateUtc(yield* DateTime.now);
  const creditId = yield* newId(KhanBankCreditId);

  const [inserted] = yield* db
    .insert(khanBankCredits)
    .values({
      id: creditId,
      sha256,
      account: parsed.account,
      amount: parsed.amount,
      senderName: parsed.senderName,
      description: parsed.description,
      rawSms: input.rawSms,
      happenedAt,
      receivedAt,
    })
    .onConflictDoNothing({ target: khanBankCredits.sha256 })
    .returning({ id: khanBankCredits.id });

  if (inserted === undefined) {
    return { status: "duplicate" as const, sha256 };
  }

  const minCreated = DateTime.toDateUtc(
    DateTime.subtract(happenedAtDt, { days: SMS_WINDOW_BEFORE_DAYS }),
  );

  const maxCreated = DateTime.toDateUtc(
    DateTime.add(happenedAtDt, { minutes: SMS_WINDOW_AFTER_MINUTES }),
  );

  const openOrders = yield* db
    .select({
      id: orders.id,
      number: orders.number,
      status: orders.status,
      total: orders.total,
      phone: customers.phone,
    })
    .from(orders)
    .leftJoin(customers, eq(customers.id, orders.customerId))
    .where(
      and(
        inArray(orders.status, ["new", "ready_to_pack", "paid"]),
        gte(orders.createdAt, minCreated),
        lte(orders.createdAt, maxCreated),
      ),
    );

  const orderIds = openOrders.map((order) => order.id);

  const paidRows =
    orderIds.length === 0
      ? []
      : yield* db
          .select({
            orderId: payments.orderId,
            paid: sum(payments.amount).mapWith(Number),
          })
          .from(payments)
          .where(inArray(payments.orderId, orderIds))
          .groupBy(payments.orderId);

  const paidByOrder = new Map(paidRows.map((row) => [row.orderId, row.paid ?? 0]));

  const manualRows =
    orderIds.length === 0
      ? []
      : yield* db
          .select({
            id: payments.id,
            orderId: payments.orderId,
            amount: payments.amount,
          })
          .from(payments)
          .where(
            and(
              inArray(payments.orderId, orderIds),
              eq(payments.method, "transfer"),
              isNull(payments.providerRef),
              eq(payments.amount, parsed.amount),
            ),
          );

  const manualByOrder = new Map<OrderId, typeof manualRows>();

  for (const row of manualRows) {
    const existing = manualByOrder.get(row.orderId) ?? [];
    existing.push(row);
    manualByOrder.set(row.orderId, existing);
  }

  const tokenMatches = openOrders.filter(
    (order) =>
      hasStandaloneToken(parsed.description, String(order.number)) ||
      (order.phone !== null && hasStandaloneToken(parsed.description, order.phone)),
  );

  // Symmetric manual-transfer attachment takes priority so money is never double-counted.
  let attachPool: typeof openOrders = [];

  if (tokenMatches.length === 1) {
    attachPool = tokenMatches;
  } else if (tokenMatches.length === 0) {
    attachPool = openOrders;
  }

  const manualCandidates = attachPool.flatMap((order) => manualByOrder.get(order.id) ?? []);

  if (manualCandidates.length === 1 && manualCandidates[0] !== undefined) {
    const manual = manualCandidates[0];
    yield* attachManualTransfer(creditId, manual.orderId, manual.id, sha256);

    return {
      status: "matched" as const,
      creditId,
      sha256,
      orderId: manual.orderId,
      paymentId: manual.id,
      attachedToManual: true,
    };
  }

  const matchCandidates =
    tokenMatches.length > 0
      ? tokenMatches
      : openOrders.filter(
          (order) => order.total - (paidByOrder.get(order.id) ?? 0) === parsed.amount,
        );

  if (matchCandidates.length === 1 && matchCandidates[0] !== undefined) {
    const target = matchCandidates[0];
    const remaining = target.total - (paidByOrder.get(target.id) ?? 0);

    if (remaining === parsed.amount) {
      const recorded = yield* recordPaymentForCredit(target.id, parsed.amount, sha256, "khan-sms");

      yield* db
        .update(khanBankCredits)
        .set({ paymentId: recorded.paymentId, matchedOrderId: target.id })
        .where(eq(khanBankCredits.id, creditId));

      return {
        status: "matched" as const,
        creditId,
        sha256,
        orderId: target.id,
        paymentId: recorded.paymentId,
        attachedToManual: false,
      };
    }
  }

  yield* notify(
    "unmatched_transfer",
    `Таараагүй шилжүүлэг (${config.khanAccount}): ${tugrik(parsed.amount)} — ${parsed.description}`,
    {
      idempotencyKey: `unmatched_khan:${sha256}`,
      payload: { creditId, sha256, amount: parsed.amount, description: parsed.description },
    },
  );

  return { status: "unmatched" as const, creditId, sha256 };
}, transaction);

/** Mom manually assigns an unmatched Khan Bank credit to an order in one transaction. */
export const assignKhanCredit = Effect.fn("assignKhanCredit")(function* assignKhanCredit(
  creditId: KhanBankCreditId,
  orderId: OrderId,
  actor: string,
) {
  const db = yield* Database;

  const [credit] = yield* db
    .select()
    .from(khanBankCredits)
    .where(eq(khanBankCredits.id, creditId))
    .for("update");

  if (credit === undefined || credit.paymentId !== null) {
    return yield* new KhanCreditUnavailable({ creditId });
  }

  const [order] = yield* db.select().from(orders).where(eq(orders.id, orderId)).for("update");

  if (order === undefined) {
    return yield* new OrderNotFound({ orderId });
  }

  const [manual] = yield* db
    .select({ id: payments.id })
    .from(payments)
    .where(
      and(
        eq(payments.orderId, orderId),
        eq(payments.method, "transfer"),
        isNull(payments.providerRef),
        eq(payments.amount, credit.amount),
      ),
    );

  if (manual !== undefined) {
    yield* attachManualTransfer(creditId, orderId, manual.id, credit.sha256);

    return { paymentId: manual.id, attachedToManual: true };
  }

  const recorded = yield* recordPaymentForCredit(orderId, credit.amount, credit.sha256, actor);

  yield* db
    .update(khanBankCredits)
    .set({ paymentId: recorded.paymentId, matchedOrderId: orderId })
    .where(eq(khanBankCredits.id, creditId));

  return { paymentId: recorded.paymentId, attachedToManual: false };
}, transaction);

/** Upserts the latest heartbeat timestamp for an external device. */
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

/**
 * Alerts Telegram if the SMS-forwarding iPhone has been silent for >2 hours
 * during Ulaanbaatar daytime (09:00-22:00 UTC+8).
 */
export const checkIphoneHeartbeat = Effect.fn("checkIphoneHeartbeat")(
  function* checkIphoneHeartbeat() {
    const db = yield* Database;
    const nowDt = yield* DateTime.now;
    const ubHour = DateTime.toPartsUtc(DateTime.add(nowDt, { hours: 8 })).hour;

    if (ubHour < UB_ALERT_START_HOUR || ubHour >= UB_ALERT_END_HOUR) {
      return { alerted: false as const, reason: "outside_hours" as const };
    }

    const [row] = yield* db
      .select()
      .from(deviceHeartbeats)
      .where(eq(deviceHeartbeats.deviceKey, IPHONE_DEVICE_KEY));

    const cutoff = DateTime.toDateUtc(DateTime.subtract(nowDt, { hours: HEARTBEAT_SILENCE_HOURS }));

    if (row !== undefined && row.lastSeenAt > cutoff) {
      return { alerted: false as const, reason: "healthy" as const };
    }

    if (row?.lastAlertAt != null && row.lastAlertAt > cutoff) {
      return { alerted: false as const, reason: "cooldown" as const };
    }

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

    return { alerted: true as const };
  },
  dieOnDatabaseError,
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

    if (!authorized) {
      return HttpServerResponse.jsonUnsafe({ ok: false, error: "unauthorized" }, { status: 401 });
    }

    const body = yield* HttpServerRequest.schemaBodyJson(KhanSmsIncoming);
    const result = yield* ingestKhanSms(body);

    return HttpServerResponse.jsonUnsafe({ ok: true, ...result });
  },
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

  if (!authorized) {
    return HttpServerResponse.jsonUnsafe({ ok: false, error: "unauthorized" }, { status: 401 });
  }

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
});
