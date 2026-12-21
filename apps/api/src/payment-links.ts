import {
  newId,
  OrderId,
  OrderNotFound,
  PaymentLinkId,
  PaymentLinkNotFound,
} from "@amerik/contracts";
import { Database, dieOnDatabaseError, schema, schemaV22 } from "@amerik/db";
import { and, asc, desc, eq, gt, isNull, or, sum } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { HttpRouter, HttpServerResponse } from "effect/http";

import { sha256Hex } from "./khan-sms";

const { orderLines, orders, payments, products, qpayInvoices, storeConfig } = schema;

const { paymentLinks } = schemaV22;

const LINK_TTL_DAYS = 7;

const randomCode = () =>
  Effect.sync(() => {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);

    return Array.from(bytes)
      .map((byte) => byte.toString(36).padStart(2, "0"))
      .join("")
      .slice(0, 12);
  });

/** Creates a signed `/pay/:code` link or returns the existing non-expired link for the order. */
export const createPaymentLink = Effect.fn("createPaymentLink")(function* createPaymentLink(
  orderId: OrderId,
) {
  const db = yield* Database;
  const [order] = yield* db.select({ id: orders.id }).from(orders).where(eq(orders.id, orderId));

  if (order === undefined) return yield* new OrderNotFound({ orderId });

  const nowDt = yield* DateTime.now;
  const nowDate = DateTime.toDateUtc(nowDt);

  const [existing] = yield* db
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

  if (existing !== undefined) {
    return { id: existing.id, code: existing.code, expiresAt: existing.expiresAt };
  }

  const code = yield* randomCode();
  const tokenHash = yield* sha256Hex(code);
  const id = yield* newId(PaymentLinkId);
  const expiresAt = DateTime.toDateUtc(DateTime.add(nowDt, { days: LINK_TTL_DAYS }));

  yield* db.insert(paymentLinks).values({
    id,
    orderId,
    code,
    tokenHash,
    expiresAt,
    createdAt: nowDate,
  });

  return { id, code, expiresAt };
}, dieOnDatabaseError);

/** Resolves `/pay/:code` with order lines, payments, QPay invoices, and live store config. */
export const resolvePaymentLink = Effect.fn("resolvePaymentLink")(function* resolvePaymentLink(
  code: string,
) {
  const db = yield* Database;
  const nowDate = DateTime.toDateUtc(yield* DateTime.now);
  const tokenHash = yield* sha256Hex(code);

  const [link] = yield* db
    .select()
    .from(paymentLinks)
    .where(and(eq(paymentLinks.code, code), eq(paymentLinks.tokenHash, tokenHash)));

  if (link === undefined) {
    return yield* new PaymentLinkNotFound({ code });
  }

  if (link.expiresAt !== null && link.expiresAt <= nowDate) {
    return yield* new PaymentLinkNotFound({ code });
  }

  const [[order], lines, [paidRow], invoices, [config]] = yield* Effect.all([
    db.select().from(orders).where(eq(orders.id, link.orderId)),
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
      .where(eq(orderLines.orderId, link.orderId))
      .orderBy(asc(products.name)),
    db
      .select({ paid: sum(payments.amount).mapWith(Number) })
      .from(payments)
      .where(eq(payments.orderId, link.orderId)),
    db
      .select({
        id: qpayInvoices.id,
        amount: qpayInvoices.amount,
        createdAt: qpayInvoices.createdAt,
      })
      .from(qpayInvoices)
      .where(eq(qpayInvoices.orderId, link.orderId))
      .orderBy(desc(qpayInvoices.createdAt)),
    db.select().from(storeConfig).where(eq(storeConfig.id, 1)),
  ]);

  if (order === undefined) {
    return yield* new PaymentLinkNotFound({ code });
  }

  if (config === undefined) {
    return yield* Effect.die("shop.store_config row 1 is missing");
  }

  const paid = paidRow?.paid ?? 0;

  return {
    code: link.code,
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

/** Public `GET /pay/:code` JSON handler. */
export const paymentLinkRoute = Effect.gen(function* handlePaymentLink() {
  const params = yield* HttpRouter.params;
  const code = params.code ?? "";
  const resolved = yield* resolvePaymentLink(code);

  return HttpServerResponse.jsonUnsafe(resolved);
}).pipe(
  Effect.catchTag("PaymentLinkNotFound", () =>
    Effect.succeed(
      HttpServerResponse.jsonUnsafe({ ok: false, error: "not_found" }, { status: 404 }),
    ),
  ),
  Effect.withSpan("paymentLinkRoute"),
);
