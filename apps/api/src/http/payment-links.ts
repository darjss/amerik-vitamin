import {
  type FindOrder,
  newId,
  OrderId,
  OrderNumber,
  PaymentLinkExpired,
  PaymentLinkId,
  PaymentLinkNotFound,
  TrackingNotFound,
} from "@amerik/contracts";
import { Database, dieOnDatabaseError, schema, transaction } from "@amerik/db";
import { and, asc, desc, eq, gt, isNull, or } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { HttpRouter, HttpServerResponse } from "effect/http";

import * as Redacted from "effect/Redacted";
import * as Base64Url from "effect/encoding/Base64Url";
import { sha256Hex, randomCode, signHmacSha256, verifyHmacSha256 } from "./crypto";
import { PRIVATE_NO_STORE_CACHE_CONTROL } from "./edge-cache";
import { lockOrder, paidSum } from "../domain/orders";
import { loadStoreConfig } from "../domain/store";
import type { SmsDetails } from "../providers/outbox";

const { customers, orderLines, orders, products, qpayInvoices } = schema;

const { paymentLinks } = schema;

const LINK_TTL_DAYS = 7;

const TRACKING_TTL_DAYS = 365;

const LINK_NONCE = /^[A-Za-z0-9_-]{24}$/u;

const PAYMENT_CODE = /^[A-Za-z0-9_-]{24}\.[A-Za-z0-9_-]{43}$/u;

const TRACKING_TOKEN = /^[0-9a-f-]{36}\.[0-9]{10,12}\.[A-Za-z0-9_-]{43}$/u;

const sign = (message: string, secret: Redacted.Redacted<string>) =>
  Effect.map(signHmacSha256(Redacted.value(secret), message), Base64Url.encode);

const isSigned = (message: string, signature: string, secret: Redacted.Redacted<string>) =>
  verifyHmacSha256(Redacted.value(secret), message, signature, "base64url");

const newestOpenLink = Effect.fn("newestOpenLink")(function* newestOpenLink(
  orderId: OrderId,
  now: DateTime.Utc,
) {
  const db = yield* Database;

  const [latest] = yield* db
    .select()
    .from(paymentLinks)
    .where(
      and(
        eq(paymentLinks.orderId, orderId),
        or(isNull(paymentLinks.expiresAt), gt(paymentLinks.expiresAt, DateTime.toDateUtc(now))),
      ),
    )
    .orderBy(desc(paymentLinks.createdAt))
    .limit(1);

  return latest && LINK_NONCE.test(latest.code) ? latest : undefined;
});

const orderForBuyer = Effect.fn("orderForBuyer")(function* orderForBuyer(
  order: typeof orders.$inferSelect,
) {
  const db = yield* Database;
  const paid = yield* paidSum(order.id);

  const lines = yield* db
    .select({
      productId: orderLines.productId,
      name: products.name,
      nameMn: products.nameMn,
      quantity: orderLines.quantity,
      unitPrice: orderLines.unitPrice,
    })
    .from(orderLines)
    .innerJoin(products, eq(products.id, orderLines.productId))
    .where(eq(orderLines.orderId, order.id))
    .orderBy(asc(products.name));

  return {
    id: order.id,
    number: order.number,
    status: order.status,
    terms: order.terms,
    fulfillment: order.fulfillment,
    deliveryFee: order.deliveryFee,
    total: order.total,
    paid,
    balance: order.total - paid,
    lines,
  };
});

const configForBuyer = Effect.map(loadStoreConfig(), (config) => ({
  khanAccount: config.khanAccount,
  khanAccountFull: config.khanAccountFull,
  khanAccountName: config.khanAccountName,
  deliveryFee: config.deliveryFee,
  cutoffHourUb: config.cutoffHourUb,
  cutoffMinuteUb: config.cutoffMinuteUb,
}));

export const createTrackingToken = Effect.fn("createTrackingToken")(function* createTrackingToken(
  orderId: OrderId,
  secret: Redacted.Redacted<string>,
) {
  const expiresAt = DateTime.add(yield* DateTime.now, { days: TRACKING_TTL_DAYS });
  const expiresAtSec = Math.floor(DateTime.toEpochMillis(expiresAt) / 1000);
  const signature = yield* sign(`tracking:${orderId}:${expiresAtSec}`, secret);

  return `${orderId}.${expiresAtSec}.${signature}`;
});

export const smsLinkTo = (storeUrl: string, secret: Redacted.Redacted<string>) =>
  Effect.fn("smsLink")(function* smsLink(target: SmsDetails) {
    const path =
      target.trackingOrderId !== undefined
        ? `/order/${yield* createTrackingToken(target.trackingOrderId, secret)}`
        : target.productSlug !== undefined
          ? `/p/${encodeURIComponent(target.productSlug)}`
          : "";

    return storeUrl === "" || path === "" ? "" : new URL(path, storeUrl).href;
  });

export const createPaymentLinkInTx = Effect.fn("createPaymentLinkInTx")(
  function* createPaymentLinkInTx(orderId: OrderId, secret: Redacted.Redacted<string>) {
    const db = yield* Database;
    yield* lockOrder(orderId);
    const nowDt = yield* DateTime.now;
    const nowDate = DateTime.toDateUtc(nowDt);

    const existing = yield* newestOpenLink(orderId, nowDt);
    const nonce = existing?.code ?? (yield* randomCode);
    const id = existing?.id ?? (yield* newId(PaymentLinkId));

    const expiresAt =
      existing === undefined
        ? DateTime.toDateUtc(DateTime.add(nowDt, { days: LINK_TTL_DAYS }))
        : existing.expiresAt;

    const signature = yield* sign(nonce, secret);
    const tokenHash = yield* sha256Hex(signature);
    yield* db
      .insert(paymentLinks)
      .values({ id, orderId, code: nonce, tokenHash, expiresAt, createdAt: nowDate })
      .onConflictDoUpdate({ target: paymentLinks.id, set: { tokenHash } })
      .pipe(Effect.when(Effect.succeed(existing?.tokenHash !== tokenHash)));

    return { id, code: `${nonce}.${signature}`, expiresAt };
  },
);

export const createPaymentLink = (orderId: OrderId, secret: Redacted.Redacted<string>) =>
  createPaymentLinkInTx(orderId, secret).pipe(transaction);

export const resolvePaymentLink = Effect.fn("resolvePaymentLink")(function* resolvePaymentLink(
  code: string,
  secret: Redacted.Redacted<string>,
) {
  const db = yield* Database;
  const [nonce, signature] = code.split(".");
  const missing = () => new PaymentLinkNotFound({ code });
  yield* Effect.succeed(PAYMENT_CODE.test(code)).pipe(Effect.filterOrFail(Boolean, missing));
  yield* isSigned(nonce, signature, secret).pipe(Effect.filterOrFail(Boolean, missing));
  const nowDate = DateTime.toDateUtc(yield* DateTime.now);

  const [found] = yield* db
    .select({ expiresAt: paymentLinks.expiresAt, order: orders })
    .from(paymentLinks)
    .innerJoin(orders, eq(orders.id, paymentLinks.orderId))
    .where(
      and(eq(paymentLinks.code, nonce), eq(paymentLinks.tokenHash, yield* sha256Hex(signature))),
    );

  const { expiresAt, order } = yield* Effect.fromNullishOr(found).pipe(Effect.mapError(missing));
  const buyerOrder = yield* orderForBuyer(order);

  yield* expiresAt === null || expiresAt > nowDate
    ? Effect.void
    : Effect.fail(new PaymentLinkExpired({ paid: buyerOrder.paid }));

  const invoices = yield* db
    .select({
      id: qpayInvoices.id,
      amount: qpayInvoices.amount,
      createdAt: qpayInvoices.createdAt,
    })
    .from(qpayInvoices)
    .where(eq(qpayInvoices.orderId, order.id))
    .orderBy(desc(qpayInvoices.createdAt));

  return {
    code,
    trackingToken: yield* createTrackingToken(order.id, secret),
    expiresAt: expiresAt?.toISOString() ?? null,
    order: buyerOrder,
    invoices: invoices.map((invoice) => ({
      id: invoice.id,
      amount: invoice.amount,
      createdAt: invoice.createdAt.toISOString(),
    })),
    storeConfig: yield* configForBuyer,
  };
}, dieOnDatabaseError);

export const resolveOrderTracking = Effect.fn("resolveOrderTracking")(
  function* resolveOrderTracking(token: string, secret: Redacted.Redacted<string>) {
    const db = yield* Database;

    return yield* PAYMENT_CODE.test(token)
      ? resolvePaymentLink(token, secret).pipe(
          Effect.map((resolved) => ({
            token: resolved.trackingToken,
            expiresAt: resolved.expiresAt ?? new Date(0).toISOString(),
            paymentCode: resolved.code,
            order: resolved.order,
            storeConfig: resolved.storeConfig,
          })),
          Effect.catchTags({
            PaymentLinkNotFound: () => Effect.fail(new TrackingNotFound()),
            PaymentLinkExpired: () => Effect.fail(new TrackingNotFound()),
          }),
        )
      : Effect.gen(function* resolveTracking() {
          const [rawOrderId, rawExpires, signature] = token.split(".");
          const missing = () => new TrackingNotFound();

          yield* Effect.succeed(TRACKING_TOKEN.test(token)).pipe(
            Effect.filterOrFail(Boolean, missing),
          );

          yield* isSigned(`tracking:${rawOrderId}:${rawExpires}`, signature, secret).pipe(
            Effect.filterOrFail(Boolean, missing),
          );

          const nowDt = yield* DateTime.now;
          const expiresAtMs = Number(rawExpires) * 1000;

          yield* Effect.succeed(expiresAtMs > DateTime.toEpochMillis(nowDt)).pipe(
            Effect.filterOrFail(Boolean, missing),
          );

          const orderId = OrderId.make(rawOrderId);

          const [row] = yield* db.select().from(orders).where(eq(orders.id, orderId));
          const order = yield* Effect.fromNullishOr(row).pipe(Effect.mapError(missing));
          const openLink = yield* newestOpenLink(orderId, nowDt);

          const paymentCode =
            openLink === undefined
              ? null
              : `${openLink.code}.${yield* sign(openLink.code, secret)}`;

          return {
            token,
            expiresAt: new Date(expiresAtMs).toISOString(),
            paymentCode,
            order: yield* orderForBuyer(order),
            storeConfig: yield* configForBuyer,
          };
        });
  },
  dieOnDatabaseError,
);

const numberedAs = (number: string) =>
  /^[0-9]{1,9}$/u.test(number) && Number(number) > 0
    ? or(eq(orders.number, OrderNumber.make(Number(number))), eq(orders.legacyNumber, number))
    : eq(orders.legacyNumber, number.toUpperCase());

export const findOrder = Effect.fn("findOrder")(function* findOrder(
  { number, phone }: FindOrder,
  secret: Redacted.Redacted<string>,
) {
  const db = yield* Database;

  const [found] = yield* db
    .select({ id: orders.id })
    .from(orders)
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .where(and(eq(customers.phone, phone), numberedAs(number)))
    .orderBy(desc(orders.createdAt))
    .limit(1);

  const { id } = yield* Effect.fromNullishOr(found).pipe(
    Effect.mapError(() => new TrackingNotFound()),
  );

  return { trackingToken: yield* createTrackingToken(id, secret) };
}, dieOnDatabaseError);

const linkNotFound = () =>
  Effect.succeed(
    HttpServerResponse.jsonUnsafe(
      { ok: false, error: "not_found" },
      { status: 404, headers: { "cache-control": PRIVATE_NO_STORE_CACHE_CONTROL } },
    ),
  );

export const paymentLinkRoute = Effect.fn("paymentLinkRoute")(
  function* handlePaymentLink(secret: Redacted.Redacted<string>) {
    const params = yield* HttpRouter.params;
    const code = params.code ?? "";
    const resolved = yield* resolvePaymentLink(code, secret);

    return HttpServerResponse.jsonUnsafe(resolved, {
      headers: { "cache-control": PRIVATE_NO_STORE_CACHE_CONTROL },
    });
  },
  Effect.catchTags({ PaymentLinkNotFound: linkNotFound, PaymentLinkExpired: linkNotFound }),
);
