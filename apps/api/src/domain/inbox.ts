import { LOW_STOCK, OrderNotFound } from "@amerik/contracts";
import type { ListOrders, OrderId, OrderQueue } from "@amerik/contracts";
import { AUTO_CANCEL_ACTOR, Database, dieOnDatabaseError, owing, schema, toShip } from "@amerik/db";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  like,
  lte,
  sum,
} from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";

import { unansweredByTu } from "./orders";

const {
  brands,
  customers,
  deliveryDispatches,
  legacyOrderLines,
  orderEvents,
  orderLines,
  orders,
  payments,
  products,
} = schema;

const summary = {
  id: orders.id,
  number: orders.number,
  status: orders.status,
  terms: orders.terms,
  source: orders.source,
  fulfillment: orders.fulfillment,
  total: orders.total,
  createdAt: orders.createdAt,
  customerPhone: customers.phone,
  address: orders.address,
  notes: orders.notes,
  paid: sum(payments.amount).mapWith(Number),
};

const withBalance = <Row extends { total: number; paid: number | null }>(row: Row) => {
  const paid = row.paid ?? 0;

  return { ...row, paid, balance: row.total - paid };
};

const startOfToday = DateTime.now.pipe(
  Effect.map((now) =>
    DateTime.toDateUtc(
      DateTime.startOf(DateTime.setZoneNamedUnsafe(now, "Asia/Ulaanbaatar"), "day"),
    ),
  ),
);

const awaitingPayment = and(eq(orders.status, "new"), eq(orders.terms, "prepay"));

const AUTO_CANCELLED_MATCH_DAYS = 14;

const inQueue = (queue: OrderQueue, now: DateTime.Utc) =>
  Match.value(queue).pipe(
    Match.when("to_ship", () => toShip),
    Match.when("awaiting_payment", () => awaitingPayment),
    Match.when("owing", () =>
      owing(DateTime.toDateUtc(DateTime.subtract(now, { days: AUTO_CANCELLED_MATCH_DAYS }))),
    ),
    Match.exhaustive,
  );

const lineViews = Effect.fn("lineViews")(function* lineViews(orderIds: ReadonlyArray<OrderId>) {
  const db = yield* Database;

  const rows =
    orderIds.length === 0
      ? []
      : yield* db
          .select({
            orderId: orderLines.orderId,
            productId: orderLines.productId,
            name: products.name,
            brand: brands.name,
            count: products.count,
            images: products.images,
            quantity: orderLines.quantity,
            unitPrice: orderLines.unitPrice,
          })
          .from(orderLines)
          .innerJoin(products, eq(products.id, orderLines.productId))
          .innerJoin(brands, eq(brands.id, products.brandId))
          .where(inArray(orderLines.orderId, orderIds))
          .orderBy(asc(products.name))
          .pipe(dieOnDatabaseError);

  return Map.groupBy(
    rows.map(({ images, ...line }) => ({ ...line, image: images[0] ?? null })),
    (line) => line.orderId,
  );
});

const unlinkedLines = Effect.fn("unlinkedLines")(function* unlinkedLines(
  orderIds: ReadonlyArray<OrderId>,
) {
  const db = yield* Database;

  const rows =
    orderIds.length === 0
      ? []
      : yield* db
          .select({
            orderId: legacyOrderLines.orderId,
            slug: legacyOrderLines.legacySlug,
            quantity: legacyOrderLines.quantity,
            unitPrice: legacyOrderLines.unitPrice,
          })
          .from(legacyOrderLines)
          .where(
            and(inArray(legacyOrderLines.orderId, orderIds), isNull(legacyOrderLines.productId)),
          )
          .orderBy(asc(legacyOrderLines.legacySlug))
          .pipe(dieOnDatabaseError);

  return Map.groupBy(
    rows.map(({ slug, ...line }) => ({ ...line, name: slug.replaceAll("-", " ") })),
    (line) => line.orderId,
  );
});

export const orderSummaries = Effect.fn("orderSummaries")(function* orderSummaries(
  condition: SQL | undefined,
  page: { readonly limit: number; readonly offset: number },
) {
  const db = yield* Database;

  const rows = yield* db
    .select(summary)
    .from(orders)
    .leftJoin(customers, eq(customers.id, orders.customerId))
    .leftJoin(payments, eq(payments.orderId, orders.id))
    .where(condition)
    .groupBy(orders.id, customers.id)
    .orderBy(desc(orders.createdAt))
    .limit(page.limit)
    .offset(page.offset)
    .pipe(dieOnDatabaseError);

  const orderIds = rows.map((row) => row.id);

  const [lines, unlinked] = yield* Effect.all([lineViews(orderIds), unlinkedLines(orderIds)]);

  return rows.map((row) => ({
    ...withBalance(row),
    lines: lines.get(row.id) ?? [],
    unlinkedLines: unlinked.get(row.id) ?? [],
  }));
});

export const listOrders = Effect.fn("listOrders")(function* listOrders(input: ListOrders) {
  return yield* orderSummaries(
    and(
      input.queue === undefined ? undefined : inQueue(input.queue, yield* DateTime.now),
      input.status === undefined ? undefined : eq(orders.status, input.status),
      input.today === true ? gte(orders.createdAt, yield* startOfToday) : undefined,
      input.phone === undefined ? undefined : like(customers.phone, `%${input.phone}%`),
      input.number === undefined ? undefined : eq(orders.number, input.number),
    ),
    {
      limit: Math.min(Math.max(input.limit ?? 100, 1), 5000),
      offset: Math.max(input.offset ?? 0, 0),
    },
  );
});

export const getOrder = Effect.fn("getOrder")(function* getOrder(orderId: OrderId) {
  const db = yield* Database;

  const [[found], lines, unlinked, paid, events, unanswered] = yield* Effect.all([
    db
      .select({
        ...summary,
        customerId: orders.customerId,
        deliveryFee: orders.deliveryFee,
      })
      .from(orders)
      .leftJoin(customers, eq(customers.id, orders.customerId))
      .leftJoin(payments, eq(payments.orderId, orders.id))
      .where(eq(orders.id, orderId))
      .groupBy(orders.id, customers.id),
    lineViews([orderId]),
    unlinkedLines([orderId]),
    db
      .select({
        id: payments.id,
        amount: payments.amount,
        method: payments.method,
        actor: payments.actor,
        createdAt: payments.createdAt,
      })
      .from(payments)
      .where(eq(payments.orderId, orderId))
      .orderBy(asc(payments.createdAt)),
    db
      .select({
        id: orderEvents.id,
        type: orderEvents.type,
        actor: orderEvents.actor,
        data: orderEvents.data,
        createdAt: orderEvents.createdAt,
      })
      .from(orderEvents)
      .where(eq(orderEvents.orderId, orderId))
      .orderBy(asc(orderEvents.createdAt)),
    db
      .select({ id: deliveryDispatches.id })
      .from(deliveryDispatches)
      .where(yield* unansweredByTu(orderId)),
  ]).pipe(dieOnDatabaseError);

  const order = yield* Effect.fromNullishOr(found).pipe(
    Effect.mapError(() => new OrderNotFound({ orderId })),
  );

  const summed = withBalance(order);
  const cancellation = events.findLast((event) => event.type === "cancelled");

  const [history] =
    order.customerId === null
      ? [{ orders: 0 }]
      : yield* db
          .select({ orders: count() })
          .from(orders)
          .where(eq(orders.customerId, order.customerId))
          .pipe(dieOnDatabaseError);

  return {
    ...summed,
    reopenable:
      summed.status === "cancelled" && summed.paid > 0 && cancellation?.actor === AUTO_CANCEL_ACTOR,
    lines: lines.get(orderId) ?? [],
    unlinkedLines: unlinked.get(orderId) ?? [],
    payments: paid,
    tuUnanswered: unanswered.length > 0,
    customerOrders: history?.orders ?? 0,
    events,
  };
});

const queueCounts = Effect.fn("queueCounts")(function* queueCounts() {
  const db = yield* Database;

  const [[shipping], [awaiting]] = yield* Effect.all([
    db.select({ orders: count() }).from(orders).where(toShip),
    db.select({ orders: count() }).from(orders).where(awaitingPayment),
  ]).pipe(dieOnDatabaseError);

  return { toShip: shipping?.orders ?? 0, awaitingPayment: awaiting?.orders ?? 0 };
});

const card = {
  productId: products.id,
  name: products.name,
  brand: brands.name,
  count: products.count,
  images: products.images,
};

export const home = Effect.fn("home")(function* home() {
  const db = yield* Database;
  const today = yield* startOfToday;

  const [[paidToday], cod, shelf, low] = yield* Effect.all([
    db
      .select({ amount: sum(payments.amount).mapWith(Number) })
      .from(payments)
      .where(gte(payments.createdAt, today)),

    db
      .select({ total: orders.total, paid: sum(payments.amount).mapWith(Number) })
      .from(orders)
      .leftJoin(payments, eq(payments.orderId, orders.id))
      .where(
        and(
          eq(orders.terms, "cod"),
          inArray(orders.status, ["shipped", "delivered"]),
          isNull(orders.legacyId),
        ),
      )
      .groupBy(orders.id),
    db
      .select({ ...card, quantity: sum(orderLines.quantity).mapWith(Number) })
      .from(orderLines)
      .innerJoin(orders, eq(orders.id, orderLines.orderId))
      .innerJoin(products, eq(products.id, orderLines.productId))
      .innerJoin(brands, eq(brands.id, products.brandId))
      .where(toShip)
      .groupBy(products.id, brands.id)
      .orderBy(desc(sum(orderLines.quantity)), asc(products.name)),
    db
      .select({ ...card, stock: products.stock })
      .from(products)
      .innerJoin(brands, eq(brands.id, products.brandId))
      .where(
        and(isNull(products.archivedAt), isNotNull(products.stock), lte(products.stock, LOW_STOCK)),
      )
      .orderBy(asc(products.stock), asc(products.name))
      .limit(6),
  ]).pipe(dieOnDatabaseError);

  const counts = yield* queueCounts();
  const owed = cod.map(withBalance).filter((order) => order.balance > 0);

  const pulled = shelf.map(({ images, quantity, ...product }) => ({
    ...product,
    image: images[0] ?? null,
    quantity: quantity ?? 0,
  }));

  return {
    paidToday: paidToday?.amount ?? 0,
    codToCollect: owed.reduce((total, order) => total + order.balance, 0),
    codOrders: owed.length,
    ...counts,
    toShipPieces: pulled.reduce((total, product) => total + product.quantity, 0),
    shelf: pulled,
    lowStock: low.flatMap(({ images, stock, ...product }) =>
      stock === null ? [] : [{ ...product, image: images[0] ?? null, stock }],
    ),
  };
});

export const orderCounts = Effect.fn("orderCounts")(function* orderCounts() {
  const db = yield* Database;

  const [shipped] = yield* db
    .select({ orders: count() })
    .from(orders)
    .where(eq(orders.status, "shipped"))
    .pipe(dieOnDatabaseError);

  return { ...(yield* queueCounts()), shipped: shipped?.orders ?? 0 };
});
