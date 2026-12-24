import {
  newId,
  OrderId,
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

const { orderLines, orders, products, qpayInvoices } = schema;

const { paymentLinks } = schema;

const LINK_TTL_DAYS = 7;

const TRACKING_TTL_DAYS = 365;

const signPaymentNonce = (nonce: string, secret: Redacted.Redacted<string>) =>
  Effect.map(signHmacSha256(Redacted.value(secret), nonce), Base64Url.encode);

export const createTrackingToken = Effect.fn("createTrackingToken")(function* createTrackingToken(
  orderId: OrderId,
  secret: Redacted.Redacted<string>,
) {
  const nowDt = yield* DateTime.now;
  const expiresAtDt = DateTime.add(nowDt, { days: TRACKING_TTL_DAYS });
  const expiresAtSec = Math.floor(DateTime.toEpochMillis(expiresAtDt) / 1000);
  const message = `tracking:${orderId}:${expiresAtSec}`;
  const signature = Base64Url.encode(yield* signHmacSha256(Redacted.value(secret), message));

  return {
    token: `${orderId}.${expiresAtSec}.${signature}`,
    expiresAt: DateTime.toDateUtc(expiresAtDt).toISOString(),
  };
});

export const smsLinkTo = (storeUrl: string, secret: Redacted.Redacted<string>) =>
  Effect.fn("smsLink")(function* smsLink(target: SmsDetails) {
    const path =
      target.trackingOrderId !== undefined
        ? `/order/${(yield* createTrackingToken(target.trackingOrderId, secret)).token}`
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

    const [latest] = yield* db
      .select()
      .from(paymentLinks)
      .where(
        and(
          eq(paymentLinks.orderId, orderId),
          or(isNull(paymentLinks.expiresAt), gt(paymentLinks.expiresAt, nowDate)),
        ),
      )
      .orderBy(desc(paymentLinks.createdAt))
      .limit(1);

    const existing = latest && /^[A-Za-z0-9_-]{24}$/u.test(latest.code) ? latest : undefined;
    const nonce = existing?.code ?? (yield* randomCode);
    const id = existing?.id ?? (yield* newId(PaymentLinkId));

    const expiresAt =
      existing === undefined
        ? DateTime.toDateUtc(DateTime.add(nowDt, { days: LINK_TTL_DAYS }))
        : existing.expiresAt;

    const signature = Base64Url.encode(yield* signHmacSha256(Redacted.value(secret), nonce));
    const tokenHash = yield* sha256Hex(signature);
    yield* db
      .insert(paymentLinks)
      .values({ id, orderId, code: nonce, tokenHash, expiresAt, createdAt: nowDate })
      .onConflictDoUpdate({ target: paymentLinks.id, set: { tokenHash } })
      .pipe(Effect.when(Effect.succeed(existing?.tokenHash !== tokenHash)));

    return { id, code: `${nonce}.${signature}`, expiresAt };
  },
);

export const createPaymentLink = Effect.fn("createPaymentLink")(function* createPaymentLink(
  orderId: OrderId,
  secret: Redacted.Redacted<string>,
) {
  return yield* createPaymentLinkInTx(orderId, secret);
}, transaction);

export const resolvePaymentLink = Effect.fn("resolvePaymentLink")(function* resolvePaymentLink(
  code: string,
  secret: Redacted.Redacted<string>,
) {
  const db = yield* Database;
  const [nonce, signature] = code.split(".");
  const missing = () => new PaymentLinkNotFound({ code });
  yield* Effect.succeed(/^[A-Za-z0-9_-]{24}\.[A-Za-z0-9_-]{43}$/u.test(code)).pipe(
    Effect.filterOrFail(Boolean, missing),
  );
  yield* verifyHmacSha256(Redacted.value(secret), nonce, signature, "base64url").pipe(
    Effect.filterOrFail(Boolean, missing),
  );
  const nowDate = DateTime.toDateUtc(yield* DateTime.now);

  const [found] = yield* db
    .select({ expiresAt: paymentLinks.expiresAt, order: orders })
    .from(paymentLinks)
    .innerJoin(orders, eq(orders.id, paymentLinks.orderId))
    .where(
      and(eq(paymentLinks.code, nonce), eq(paymentLinks.tokenHash, yield* sha256Hex(signature))),
    );

  const link = yield* Effect.fromNullishOr(found).pipe(
    Effect.mapError(missing),
    Effect.filterOrFail(
      ({ expiresAt }) => expiresAt === null || expiresAt > nowDate,
      ({ order }) =>
        new PaymentLinkExpired({ paid: order.status !== "new" && order.status !== "cancelled" }),
    ),
  );

  const { order } = link;

  const [lines, paid, invoices, config] = yield* Effect.all([
    db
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
      .orderBy(asc(products.name)),
    paidSum(order.id),
    db
      .select({
        id: qpayInvoices.id,
        amount: qpayInvoices.amount,
        createdAt: qpayInvoices.createdAt,
      })
      .from(qpayInvoices)
      .where(eq(qpayInvoices.orderId, order.id))
      .orderBy(desc(qpayInvoices.createdAt)),
    loadStoreConfig(),
  ]);

  const tracking = yield* createTrackingToken(order.id, secret);

  return {
    code,
    trackingToken: tracking.token,
    expiresAt: link.expiresAt?.toISOString() ?? null,
    order: {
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
    },
    invoices: invoices.map((invoice) => ({
      id: invoice.id,
      amount: invoice.amount,
      createdAt: invoice.createdAt.toISOString(),
    })),
    storeConfig: {
      khanAccount: config.khanAccount,
      khanAccountFull: config.khanAccountFull,
      khanAccountName: config.khanAccountName,
      deliveryFee: config.deliveryFee,
      cutoffHourUb: config.cutoffHourUb,
      cutoffMinuteUb: config.cutoffMinuteUb,
    },
  };
}, dieOnDatabaseError);

export const resolveOrderTracking = Effect.fn("resolveOrderTracking")(
  function* resolveOrderTracking(token: string, secret: Redacted.Redacted<string>) {
    const db = yield* Database;
    const isLegacyPaymentCode = /^[A-Za-z0-9_-]{24}\.[A-Za-z0-9_-]{43}$/u.test(token);

    return yield* isLegacyPaymentCode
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

          yield* Effect.succeed(
            /^[0-9a-f-]{36}\.[0-9]{10,12}\.[A-Za-z0-9_-]{43}$/u.test(token),
          ).pipe(Effect.filterOrFail(Boolean, missing));

          const message = `tracking:${rawOrderId}:${rawExpires}`;
          yield* verifyHmacSha256(Redacted.value(secret), message, signature, "base64url").pipe(
            Effect.filterOrFail(Boolean, missing),
          );

          const nowDt = yield* DateTime.now;
          const nowDate = DateTime.toDateUtc(nowDt);
          const expiresAtMs = Number(rawExpires) * 1000;

          yield* Effect.succeed(expiresAtMs > DateTime.toEpochMillis(nowDt)).pipe(
            Effect.filterOrFail(Boolean, missing),
          );

          const orderId = OrderId.make(rawOrderId);

          const [[row], lines, paid, [activeLink], config] = yield* Effect.all([
            db.select().from(orders).where(eq(orders.id, orderId)),
            db
              .select({
                productId: orderLines.productId,
                name: products.name,
                nameMn: products.nameMn,
                quantity: orderLines.quantity,
                unitPrice: orderLines.unitPrice,
              })
              .from(orderLines)
              .innerJoin(products, eq(products.id, orderLines.productId))
              .where(eq(orderLines.orderId, orderId))
              .orderBy(asc(products.name)),
            paidSum(orderId),
            db
              .select({ code: paymentLinks.code })
              .from(paymentLinks)
              .where(
                and(
                  eq(paymentLinks.orderId, orderId),
                  or(isNull(paymentLinks.expiresAt), gt(paymentLinks.expiresAt, nowDate)),
                ),
              )
              .orderBy(desc(paymentLinks.createdAt))
              .limit(1),
            loadStoreConfig(),
          ]);

          const order = yield* Effect.fromNullishOr(row).pipe(Effect.mapError(missing));

          const paymentCode =
            activeLink !== undefined && /^[A-Za-z0-9_-]{24}$/u.test(activeLink.code)
              ? `${activeLink.code}.${yield* signPaymentNonce(activeLink.code, secret)}`
              : null;

          return {
            token,
            expiresAt: new Date(expiresAtMs).toISOString(),
            paymentCode,
            order: {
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
            },
            storeConfig: {
              khanAccount: config.khanAccount,
              khanAccountFull: config.khanAccountFull,
              khanAccountName: config.khanAccountName,
              deliveryFee: config.deliveryFee,
              cutoffHourUb: config.cutoffHourUb,
              cutoffMinuteUb: config.cutoffMinuteUb,
            },
          };
        });
  },
  dieOnDatabaseError,
);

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
