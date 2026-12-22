import {
  CustomerId,
  Fulfillment,
  LegacyOrderLineId,
  newId,
  OrderEventId,
  OrderId,
  OrderSource,
  OrderStatus,
  PaymentId,
  PaymentMethod,
  PaymentTerms,
} from "@amerik/contracts";
import type { ProductId } from "@amerik/contracts";
import { Database, dieOnDatabaseError, schema, transaction } from "@amerik/db";
import { and, count, eq, inArray, isNotNull, isNull, sum } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Schema from "effect/Schema";

import {
  LEGACY_LINE_AGG_SQL,
  LEGACY_ORDER_AGG_SQL,
  LEGACY_PAYMENT_AGG_SQL,
  SELECT_CUSTOMERS_SQL,
  SELECT_LINES_SQL,
  SELECT_ORDERS_SQL,
  SELECT_PAYMENTS_SQL,
  SHOP_LINE_AGG_SQL,
} from "./legacy-sql.ts";

const {
  customers,
  legacyOrderLines,
  orderEvents,
  orderLines,
  orders,
  payments,
  products,
  slugHistory,
} = schema;

const DEFAULT_ACTOR = "ops-legacy-verify";

const LegacyCustomer = Schema.Struct({
  legacyId: Schema.Int,
  phone: Schema.NullOr(Schema.String),
  address: Schema.NullOr(Schema.String),
  createdAt: Schema.Date,
});

const LegacyOrder = Schema.Struct({
  legacyId: Schema.Int,
  legacyNumber: Schema.String,
  customerLegacyId: Schema.NullOr(Schema.Int),
  customerPhone: Schema.NullOr(Schema.String),
  legacyStatus: Schema.String,
  status: OrderStatus,
  terms: PaymentTerms,
  source: OrderSource,
  fulfillment: Fulfillment,
  address: Schema.NullOr(Schema.String),
  notes: Schema.NullOr(Schema.String),
  deliveryFee: Schema.Int,
  total: Schema.Int,
  createdAt: Schema.Date,
  changedAt: Schema.Date,
});

const LegacyPayment = Schema.Struct({
  legacyId: Schema.Int,
  legacyNumber: Schema.String,
  orderLegacyId: Schema.Int,
  amount: Schema.Int,
  method: PaymentMethod,
  providerRef: Schema.NullOr(Schema.String),
  createdAt: Schema.Date,
});

const LegacyOrderLine = Schema.Struct({
  orderLegacyId: Schema.Int,
  legacyOrderNumber: Schema.String,
  legacySlug: Schema.String,
  quantity: Schema.Int,
  unitPrice: Schema.Int,
});

const AggregateTotal = Schema.Struct({
  rows: Schema.Int,
  amount: Schema.Int,
});

const AggregateLineTotal = Schema.Struct({
  rows: Schema.Int,
  qty: Schema.Int,
  subtotal: Schema.Int,
});

export interface EntityParity {
  readonly legacyCount: number;
  readonly shopCount: number;
  readonly countDiff: number;
  readonly legacyTotal: number;
  readonly shopTotal: number;
  readonly totalDiff: number;
  readonly ok: boolean;
}

export interface LineParity {
  readonly legacyCount: number;
  readonly shopCount: number;
  readonly countDiff: number;
  readonly legacyQty: number;
  readonly shopQty: number;
  readonly qtyDiff: number;
  readonly legacySubtotal: number;
  readonly shopSubtotal: number;
  readonly subtotalDiff: number;
  readonly resolvedLines: number;
  readonly unresolvedLines: number;
  readonly ok: boolean;
}

export interface LegacyParityReport {
  readonly ok: boolean;
  readonly orders: EntityParity;
  readonly payments: EntityParity;
  readonly legacyOrderLines: LineParity;
}

export interface LegacyImportSummary {
  readonly actor: string;
  readonly customersInserted: number;
  readonly customersUpdated: number;
  readonly ordersInserted: number;
  readonly ordersUpdated: number;
  readonly paymentsInserted: number;
  readonly orderEventsInserted: number;
  readonly legacyLinesInserted: number;
  readonly legacyLinesResolvedBackfill: number;
  readonly resolvedLines: number;
  readonly unresolvedLines: number;
}

const decodeRows = <S extends Schema.Top>(schemaDef: S) =>
  Schema.decodeUnknownEffect(Schema.Array(schemaDef));

const readLegacySnapshot = Effect.fn("Ops.readLegacySnapshot")(function* readLegacySnapshot() {
  const db = yield* Database;
  const rawCustomers = yield* db.$client.unsafe(SELECT_CUSTOMERS_SQL);
  const rawOrders = yield* db.$client.unsafe(SELECT_ORDERS_SQL);
  const rawPayments = yield* db.$client.unsafe(SELECT_PAYMENTS_SQL);
  const rawLines = yield* db.$client.unsafe(SELECT_LINES_SQL);

  return {
    customers: yield* decodeRows(LegacyCustomer)(rawCustomers),
    orders: yield* decodeRows(LegacyOrder)(rawOrders),
    payments: yield* decodeRows(LegacyPayment)(rawPayments),
    lines: yield* decodeRows(LegacyOrderLine)(rawLines),
  };
});

export const verifyLegacyParity = Effect.fn("Ops.verifyLegacyParity")(
  function* verifyLegacyParity() {
    const db = yield* Database;

    const legacyOrdersAgg = (yield* db.$client
      .unsafe(LEGACY_ORDER_AGG_SQL)
      .pipe(Effect.flatMap(decodeRows(AggregateTotal))))[0] ?? { rows: 0, amount: 0 };

    const legacyPaymentsAgg = (yield* db.$client
      .unsafe(LEGACY_PAYMENT_AGG_SQL)
      .pipe(Effect.flatMap(decodeRows(AggregateTotal))))[0] ?? { rows: 0, amount: 0 };

    const legacyLinesAgg = (yield* db.$client
      .unsafe(LEGACY_LINE_AGG_SQL)
      .pipe(Effect.flatMap(decodeRows(AggregateLineTotal))))[0] ?? {
      rows: 0,
      qty: 0,
      subtotal: 0,
    };

    const shopLinesAgg = (yield* db.$client
      .unsafe(SHOP_LINE_AGG_SQL)
      .pipe(Effect.flatMap(decodeRows(AggregateLineTotal))))[0] ?? {
      rows: 0,
      qty: 0,
      subtotal: 0,
    };

    const [shopOrdersAgg] = yield* db
      .select({
        rows: count(),
        amount: sum(orders.total).mapWith(Number),
      })
      .from(orders)
      .where(isNotNull(orders.legacyId));

    const [shopPaymentsAgg] = yield* db
      .select({
        rows: count(),
        amount: sum(payments.amount).mapWith(Number),
      })
      .from(payments)
      .where(isNotNull(payments.legacyId));

    const [resolvedAgg] = yield* db
      .select({ rows: count() })
      .from(legacyOrderLines)
      .where(isNotNull(legacyOrderLines.productId));

    const [unresolvedAgg] = yield* db
      .select({ rows: count() })
      .from(legacyOrderLines)
      .where(isNull(legacyOrderLines.productId));

    const shopOrderCount = shopOrdersAgg?.rows ?? 0;

    const shopOrderTotal = Number.isNaN(shopOrdersAgg?.amount ?? 0)
      ? 0
      : (shopOrdersAgg?.amount ?? 0);

    const shopPaymentCount = shopPaymentsAgg?.rows ?? 0;

    const shopPaymentTotal = Number.isNaN(shopPaymentsAgg?.amount ?? 0)
      ? 0
      : (shopPaymentsAgg?.amount ?? 0);

    const ordersParity: EntityParity = {
      legacyCount: legacyOrdersAgg.rows,
      shopCount: shopOrderCount,
      countDiff: shopOrderCount - legacyOrdersAgg.rows,
      legacyTotal: legacyOrdersAgg.amount,
      shopTotal: shopOrderTotal,
      totalDiff: shopOrderTotal - legacyOrdersAgg.amount,
      ok: shopOrderCount === legacyOrdersAgg.rows && shopOrderTotal === legacyOrdersAgg.amount,
    };

    const paymentsParity: EntityParity = {
      legacyCount: legacyPaymentsAgg.rows,
      shopCount: shopPaymentCount,
      countDiff: shopPaymentCount - legacyPaymentsAgg.rows,
      legacyTotal: legacyPaymentsAgg.amount,
      shopTotal: shopPaymentTotal,
      totalDiff: shopPaymentTotal - legacyPaymentsAgg.amount,
      ok:
        shopPaymentCount === legacyPaymentsAgg.rows &&
        shopPaymentTotal === legacyPaymentsAgg.amount,
    };

    const legacyOrderLinesParity: LineParity = {
      legacyCount: legacyLinesAgg.rows,
      shopCount: shopLinesAgg.rows,
      countDiff: shopLinesAgg.rows - legacyLinesAgg.rows,
      legacyQty: legacyLinesAgg.qty,
      shopQty: shopLinesAgg.qty,
      qtyDiff: shopLinesAgg.qty - legacyLinesAgg.qty,
      legacySubtotal: legacyLinesAgg.subtotal,
      shopSubtotal: shopLinesAgg.subtotal,
      subtotalDiff: shopLinesAgg.subtotal - legacyLinesAgg.subtotal,
      resolvedLines: resolvedAgg?.rows ?? 0,
      unresolvedLines: unresolvedAgg?.rows ?? 0,
      ok:
        shopLinesAgg.rows === legacyLinesAgg.rows &&
        shopLinesAgg.qty === legacyLinesAgg.qty &&
        shopLinesAgg.subtotal === legacyLinesAgg.subtotal,
    };

    const report: LegacyParityReport = {
      ok: ordersParity.ok && paymentsParity.ok && legacyOrderLinesParity.ok,
      orders: ordersParity,
      payments: paymentsParity,
      legacyOrderLines: legacyOrderLinesParity,
    };

    return report;
  },
  dieOnDatabaseError,
);

const importCustomers = Effect.fn("Ops.importCustomers")(function* importCustomers(
  legacyCustomers: ReadonlyArray<typeof LegacyCustomer.Type>,
) {
  const db = yield* Database;

  const existingRows = yield* db
    .select({
      id: customers.id,
      legacyId: customers.legacyId,
      phone: customers.phone,
      address: customers.address,
    })
    .from(customers)
    .where(isNotNull(customers.legacyId));

  const known = new Map(existingRows.map((row) => [row.legacyId, row]));

  const fresh = yield* Effect.forEach(
    legacyCustomers.filter((row) => !known.has(row.legacyId)),
    (row) => newId(CustomerId).pipe(Effect.map((id) => ({ ...row, id }))),
  );

  const changed = legacyCustomers.flatMap((row) => {
    const current = known.get(row.legacyId);

    return current !== undefined && (current.phone !== row.phone || current.address !== row.address)
      ? [{ id: current.id, phone: row.phone, address: row.address }]
      : [];
  });

  yield* fresh.length === 0 ? Effect.void : db.insert(customers).values(fresh);

  yield* Effect.forEach(changed, ({ id, phone, address }) =>
    db.update(customers).set({ phone, address }).where(eq(customers.id, id)),
  );

  const customerIds = new Map<number, CustomerId>();

  for (const row of [...existingRows, ...fresh].filter((row) => row.legacyId !== null)) {
    customerIds.set(yield* Effect.fromNullishOr(row.legacyId).pipe(Effect.orDie), row.id);
  }

  return {
    customerIds,
    customersInserted: fresh.length,
    customersUpdated: changed.length,
  };
});

const importOrders = Effect.fn("Ops.importOrders")(function* importOrders(
  legacyOrders: ReadonlyArray<typeof LegacyOrder.Type>,
  customerIds: ReadonlyMap<number, CustomerId>,
  actor: string,
) {
  const db = yield* Database;

  const orphanPhones = [
    ...new Set(
      legacyOrders.flatMap((row) =>
        row.customerLegacyId === null && row.customerPhone !== null ? [row.customerPhone] : [],
      ),
    ),
  ];

  const existingByPhone =
    orphanPhones.length === 0
      ? []
      : yield* db
          .select({ id: customers.id, phone: customers.phone })
          .from(customers)
          .where(inArray(customers.phone, orphanPhones));

  const customerByPhone = new Map<string, CustomerId>(
    existingByPhone.flatMap((row) => (row.phone === null ? [] : [[row.phone, row.id] as const])),
  );

  const missingOrphans = orphanPhones.filter((phone) => !customerByPhone.has(phone));

  const fallbackCustomers = yield* Effect.forEach(missingOrphans, (phone) => {
    const sample = legacyOrders.find(
      (row) => row.customerLegacyId === null && row.customerPhone === phone,
    );

    return newId(CustomerId).pipe(
      Effect.map((id) => ({
        id,
        phone,
        address: sample?.address ?? null,
        legacyId: null,
        createdAt: sample?.createdAt ?? new Date(0),
      })),
    );
  });

  yield* fallbackCustomers.length === 0
    ? Effect.void
    : db
        .insert(customers)
        .values(fallbackCustomers)
        .onConflictDoNothing({ target: customers.phone });

  const resolvedFallback =
    fallbackCustomers.length === 0
      ? []
      : yield* db
          .select({ id: customers.id, phone: customers.phone })
          .from(customers)
          .where(
            inArray(
              customers.phone,
              fallbackCustomers.map((row) => row.phone),
            ),
          );

  for (const row of resolvedFallback) {
    const _set = row.phone === null ? undefined : customerByPhone.set(row.phone, row.id);
  }

  const existingRows = yield* db
    .select({
      id: orders.id,
      legacyId: orders.legacyId,
      customerId: orders.customerId,
      status: orders.status,
      terms: orders.terms,
      source: orders.source,
      fulfillment: orders.fulfillment,
      address: orders.address,
      notes: orders.notes,
      deliveryFee: orders.deliveryFee,
      total: orders.total,
    })
    .from(orders)
    .where(isNotNull(orders.legacyId));

  const known = new Map(
    existingRows.map(({ id, legacyId, ...fields }) => [legacyId, { id, fields }]),
  );

  const entries = yield* Effect.forEach(legacyOrders, (row) =>
    Effect.gen(function* prepareOrder() {
      const customerId =
        row.customerLegacyId !== null
          ? (customerIds.get(row.customerLegacyId) ?? null)
          : row.customerPhone !== null
            ? (customerByPhone.get(row.customerPhone) ?? null)
            : null;

      const current = known.get(row.legacyId);

      const fields = {
        customerId,
        status: row.status,
        terms: row.terms,
        source: row.source,
        fulfillment: row.fulfillment,
        address: row.address,
        notes: row.notes,
        deliveryFee: row.deliveryFee,
        total: row.total,
      };

      return {
        id: current?.id ?? (yield* newId(OrderId)),
        legacyId: row.legacyId,
        legacyNumber: row.legacyNumber,
        legacyStatus: row.legacyStatus,
        createdAt: row.createdAt,
        changedAt: row.changedAt,
        fields,
        current,
      };
    }),
  );

  const fresh = entries
    .filter((row) => row.current === undefined)
    .map(({ id, legacyId, legacyNumber, createdAt, fields }) => ({
      id,
      legacyId,
      legacyNumber,
      createdAt,
      ...fields,
    }));

  const changed = entries.filter(
    (row) => row.current !== undefined && !Equal.equals(row.current.fields, row.fields),
  );

  yield* fresh.length === 0 ? Effect.void : db.insert(orders).values(fresh);

  yield* Effect.forEach(changed, ({ id, fields }) =>
    db.update(orders).set(fields).where(eq(orders.id, id)),
  );

  const existingEvents = yield* db
    .select({ orderId: orderEvents.orderId, type: orderEvents.type })
    .from(orderEvents)
    .where(eq(orderEvents.actor, actor));

  const eventKeys = new Set(existingEvents.map((row) => `${row.orderId}\0${row.type}`));
  const freshEvents: Array<typeof orderEvents.$inferInsert> = [];

  for (const entry of entries) {
    const status = entry.fields.status;

    const types: Array<typeof orderEvents.$inferInsert.type> =
      status === "new" || status === "ready_to_pack" ? ["placed"] : ["placed", status];

    for (const type of types.filter((item) => !eventKeys.has(`${entry.id}\0${item}`))) {
      freshEvents.push({
        id: yield* newId(OrderEventId),
        orderId: entry.id,
        type,
        actor,
        data: type === "placed" ? null : { legacyStatus: entry.legacyStatus },
        createdAt: type === "placed" ? entry.createdAt : entry.changedAt,
      });
    }
  }

  yield* freshEvents.length === 0 ? Effect.void : db.insert(orderEvents).values(freshEvents);

  return {
    orderIds: new Map(entries.map((entry) => [entry.legacyId, entry.id])),
    ordersInserted: fresh.length,
    ordersUpdated: changed.length,
    orderEventsInserted: freshEvents.length,
  };
});

const importPayments = Effect.fn("Ops.importPayments")(function* importPayments(
  legacyPayments: ReadonlyArray<typeof LegacyPayment.Type>,
  orderIds: ReadonlyMap<number, OrderId>,
  actor: string,
) {
  const db = yield* Database;

  const paymentRows = yield* Effect.forEach(legacyPayments, (row) =>
    Effect.all({
      id: newId(PaymentId),
      orderId: Effect.fromNullishOr(orderIds.get(row.orderLegacyId)).pipe(Effect.orDie),
    }).pipe(
      Effect.map(({ id, orderId }) => ({
        id,
        orderId,
        amount: row.amount,
        method: row.method,
        providerRef: row.providerRef,
        actor,
        legacyId: row.legacyId,
        legacyNumber: row.legacyNumber,
        createdAt: row.createdAt,
      })),
    ),
  );

  const inserted =
    paymentRows.length === 0
      ? []
      : yield* db
          .insert(payments)
          .values(paymentRows)
          .onConflictDoNothing()
          .returning({ id: payments.id });

  return inserted.length;
});

const importLegacyLines = Effect.fn("Ops.importLegacyLines")(function* importLegacyLines(
  legacyLines: ReadonlyArray<typeof LegacyOrderLine.Type>,
  orderIds: ReadonlyMap<number, OrderId>,
) {
  const db = yield* Database;
  const importedAt = DateTime.toDateUtc(yield* DateTime.now);
  const productRows = yield* db.select({ id: products.id, slug: products.slug }).from(products);

  const historyRows = yield* db
    .select({ productId: slugHistory.productId, slug: slugHistory.slug })
    .from(slugHistory);

  const productBySlug = new Map<string, ProductId>(productRows.map((row) => [row.slug, row.id]));

  const historyBySlug = new Map<string, ProductId>(
    historyRows.map((row) => [row.slug, row.productId]),
  );

  const unresolvedExisting = yield* db
    .select({ id: legacyOrderLines.id, legacySlug: legacyOrderLines.legacySlug })
    .from(legacyOrderLines)
    .where(isNull(legacyOrderLines.productId));

  const backfilled = yield* Effect.forEach(unresolvedExisting, ({ id, legacySlug }) => {
    const productId = productBySlug.get(legacySlug) ?? historyBySlug.get(legacySlug);

    return productId === undefined
      ? Effect.succeed(0)
      : db
          .update(legacyOrderLines)
          .set({ productId })
          .where(and(eq(legacyOrderLines.id, id), isNull(legacyOrderLines.productId)))
          .returning({ id: legacyOrderLines.id })
          .pipe(Effect.map((rows) => rows.length));
  });

  const lineRows = yield* Effect.forEach(legacyLines, (row) =>
    newId(LegacyOrderLineId).pipe(
      Effect.map((id) => {
        const productId =
          productBySlug.get(row.legacySlug) ?? historyBySlug.get(row.legacySlug) ?? null;

        return {
          id,
          legacyOrderNumber: row.legacyOrderNumber,
          orderId: orderIds.get(row.orderLegacyId) ?? null,
          legacySlug: row.legacySlug,
          productId,
          quantity: row.quantity,
          unitPrice: row.unitPrice,
          unitCost: null,
          importedAt,
        };
      }),
    ),
  );

  const inserted =
    lineRows.length === 0
      ? []
      : yield* db
          .insert(legacyOrderLines)
          .values(lineRows)
          .onConflictDoNothing({
            target: [legacyOrderLines.legacyOrderNumber, legacyOrderLines.legacySlug],
          })
          .returning({ id: legacyOrderLines.id });

  const resolvedOrderLines = lineRows.flatMap(({ orderId, productId, quantity, unitPrice }) =>
    orderId !== null && productId !== null ? [{ orderId, productId, quantity, unitPrice }] : [],
  );

  const groupedOrderLines = Map.groupBy(
    resolvedOrderLines,
    (line) => `${line.orderId}\0${line.productId}`,
  );

  const mergedOrderLines = Array.from(groupedOrderLines.values(), (lines) => ({
    orderId: lines[0].orderId,
    productId: lines[0].productId,
    quantity: lines.reduce((totalQty, line) => totalQty + line.quantity, 0),
    unitPrice: lines[0].unitPrice,
    unitCost: null,
  }));

  yield* mergedOrderLines.length === 0
    ? Effect.void
    : db
        .insert(orderLines)
        .values(mergedOrderLines)
        .onConflictDoNothing({ target: [orderLines.orderId, orderLines.productId] });

  const resolvedLines = lineRows.filter((row) => row.productId !== null).length;

  return {
    legacyLinesInserted: inserted.length,
    legacyLinesResolvedBackfill: backfilled.reduce((total, value) => total + value, 0),
    resolvedLines,
    unresolvedLines: lineRows.length - resolvedLines,
  };
});

const importAndVerifyLegacySnapshotWorkflow = Effect.fn("Ops.importAndVerifyLegacySnapshot")(
  function* importAndVerifyLegacySnapshotWorkflow(actor: string = DEFAULT_ACTOR) {
    const legacy = yield* readLegacySnapshot();

    const importSummary = yield* transaction(
      Effect.gen(function* runLegacyImport() {
        const { customerIds, customersInserted, customersUpdated } = yield* importCustomers(
          legacy.customers,
        );

        const { orderIds, ordersInserted, ordersUpdated, orderEventsInserted } =
          yield* importOrders(legacy.orders, customerIds, actor);

        const paymentsInserted = yield* importPayments(legacy.payments, orderIds, actor);

        const { legacyLinesInserted, legacyLinesResolvedBackfill, resolvedLines, unresolvedLines } =
          yield* importLegacyLines(legacy.lines, orderIds);

        const summary: LegacyImportSummary = {
          actor,
          customersInserted,
          customersUpdated,
          ordersInserted,
          ordersUpdated,
          paymentsInserted,
          orderEventsInserted,
          legacyLinesInserted,
          legacyLinesResolvedBackfill,
          resolvedLines,
          unresolvedLines,
        };

        return summary;
      }),
    );

    const parity = yield* verifyLegacyParity();

    return { importSummary, parity };
  },
);

export const importAndVerifyLegacySnapshot = (actor: string = DEFAULT_ACTOR) =>
  importAndVerifyLegacySnapshotWorkflow(actor).pipe(dieOnDatabaseError);
