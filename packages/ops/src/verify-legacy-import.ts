import { Database, dieOnDatabaseError, schema, transaction } from "@amerik/db";
import { and, count, eq, inArray, isNotNull, isNull, sum } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Schema from "effect/Schema";

import { decideOrder, type LegacyDecisions, settleDecidedOrders } from "./legacy-decisions.ts";
import {
  backfillLegacyLineProducts,
  insertLegacyLines,
  insertLegacyPayments,
  insertMissingOrderEvents,
  insertNewLegacyOrders,
  insertResolvedOrderLines,
  prepareLegacyLines,
  readLegacySnapshot,
  saveLegacyCustomers,
} from "./legacy-rows.ts";
import {
  type LegacyCustomer,
  legacyLineAggSql,
  legacyOrderAggSql,
  legacyPaymentAggSql,
  type LegacyScope,
  SHOP_LINE_AGG_SQL,
} from "./legacy-sql.ts";

const { customers, orders, payments } = schema;

const AggregateTotal = Schema.Struct({
  rows: Schema.Int,
  amount: Schema.Int,
});

const LineTotal = Schema.Struct({
  rows: Schema.Int,
  qty: Schema.Int,
  subtotal: Schema.Int,
});

const ShopLineTotal = Schema.Struct({ ...LineTotal.fields, resolved: Schema.Int });

const aggregate = Effect.fn("Ops.aggregate")(function* aggregate<S extends Schema.Top>(
  row: S,
  statement: string,
) {
  const db = yield* Database;
  const rows = yield* db.$client.unsafe(statement);
  const [only] = yield* Schema.decodeUnknownEffect(Schema.NonEmptyArray(row))(rows);

  return only;
});

const compareTotals = (
  legacy: typeof AggregateTotal.Type,
  shop: { readonly rows: number; readonly amount: number | null },
) => {
  const countDiff = shop.rows - legacy.rows;
  const shopTotal = shop.amount ?? 0;
  const totalDiff = shopTotal - legacy.amount;

  return {
    legacyCount: legacy.rows,
    shopCount: shop.rows,
    countDiff,
    legacyTotal: legacy.amount,
    shopTotal,
    totalDiff,
    ok: countDiff === 0 && totalDiff === 0,
  };
};

const compareLines = (legacy: typeof LineTotal.Type, shop: typeof ShopLineTotal.Type) => {
  const countDiff = shop.rows - legacy.rows;
  const qtyDiff = shop.qty - legacy.qty;
  const subtotalDiff = shop.subtotal - legacy.subtotal;

  return {
    legacyCount: legacy.rows,
    shopCount: shop.rows,
    countDiff,
    legacyQty: legacy.qty,
    shopQty: shop.qty,
    qtyDiff,
    legacySubtotal: legacy.subtotal,
    shopSubtotal: shop.subtotal,
    subtotalDiff,
    resolvedLines: shop.resolved,
    unresolvedLines: shop.rows - shop.resolved,
    ok: countDiff === 0 && qtyDiff === 0 && subtotalDiff === 0,
  };
};

export const verifyLegacyParity = Effect.fn("Ops.verifyLegacyParity")(function* verifyLegacyParity(
  scope: LegacyScope,
) {
  const db = yield* Database;
  const legacyOrders = yield* aggregate(AggregateTotal, legacyOrderAggSql(scope));
  const legacyPayments = yield* aggregate(AggregateTotal, legacyPaymentAggSql(scope));
  const legacyLines = yield* aggregate(LineTotal, legacyLineAggSql(scope));
  const shopLines = yield* aggregate(ShopLineTotal, SHOP_LINE_AGG_SQL);

  const [shopOrders] = yield* db
    .select({ rows: count(), amount: sum(orders.total).mapWith(Number) })
    .from(orders)
    .where(isNotNull(orders.legacyId));

  const [shopPayments] = yield* db
    .select({ rows: count(), amount: sum(payments.amount).mapWith(Number) })
    .from(payments)
    .where(isNotNull(payments.legacyId));

  const parity = {
    orders: compareTotals(legacyOrders, shopOrders),
    payments: compareTotals(legacyPayments, shopPayments),
    legacyOrderLines: compareLines(legacyLines, shopLines),
  };

  return { ok: parity.orders.ok && parity.payments.ok && parity.legacyOrderLines.ok, ...parity };
}, dieOnDatabaseError);

const linkCustomersByPhone = Effect.fn("Ops.linkCustomersByPhone")(function* linkCustomersByPhone(
  legacyCustomers: ReadonlyArray<typeof LegacyCustomer.Type>,
) {
  const db = yield* Database;

  const legacyIdByPhone = new Map(
    legacyCustomers.flatMap(({ phone, legacyId }) =>
      phone === null ? [] : [[phone, legacyId] as const],
    ),
  );

  const alreadyShoppingHere = yield* db
    .select({ id: customers.id, phone: customers.phone })
    .from(customers)
    .where(and(isNull(customers.legacyId), inArray(customers.phone, [...legacyIdByPhone.keys()])));

  yield* Effect.forEach(alreadyShoppingHere, ({ id, phone }) =>
    db
      .update(customers)
      .set({ legacyId: legacyIdByPhone.get(phone ?? "") })
      .where(eq(customers.id, id)),
  );
});

const importLegacySnapshot = Effect.fn("Ops.importLegacySnapshot")(function* importLegacySnapshot(
  legacy: Effect.Success<ReturnType<typeof readLegacySnapshot>>,
  actor: string,
  decisions: typeof LegacyDecisions.Type | undefined,
) {
  const db = yield* Database;
  yield* linkCustomersByPhone(legacy.customers);

  const imported = yield* saveLegacyCustomers(legacy.customers, (current, row) => ({
    phone: current.phone || row.phone,
    address: current.address?.trim() ? current.address : row.address,
  }));

  const { entries, fresh, orderIds } = yield* insertNewLegacyOrders(
    decisions === undefined
      ? legacy.orders
      : legacy.orders.map((order) => decideOrder(order, decisions)),
    imported.customerIds,
  );

  const changed = entries.filter(
    (row) => row.current !== undefined && !Equal.equals(row.current.fields, row.fields),
  );

  yield* Effect.forEach(changed, ({ id, fields }) =>
    db.update(orders).set(fields).where(eq(orders.id, id)),
  );

  const orderEventsInserted = yield* insertMissingOrderEvents({
    entries,
    actor,
    recordedBy: [actor],
  });

  const paymentsInserted = yield* insertLegacyPayments(legacy.payments, orderIds, actor);

  const settledByDecision =
    decisions === undefined
      ? null
      : yield* settleDecidedOrders({
          orders: legacy.orders,
          payments: legacy.payments,
          orderIds,
          decisions,
          actor,
        });

  const { lines, productBySlug, unresolved } = yield* prepareLegacyLines(legacy.lines, orderIds);

  const legacyLinesResolvedBackfill = yield* backfillLegacyLineProducts(productBySlug);
  const legacyLinesInserted = yield* insertLegacyLines(lines);
  yield* insertResolvedOrderLines(lines);

  return {
    actor,
    customersInserted: imported.inserted,
    customersUpdated: imported.updated,
    ordersInserted: fresh.length,
    ordersUpdated: changed.length,
    paymentsInserted,
    settledByDecision,
    orderEventsInserted,
    legacyLinesInserted,
    legacyLinesResolvedBackfill,
    resolvedLines: lines.length - unresolved,
    unresolvedLines: unresolved,
  };
}, transaction);

export const importAndVerifyLegacySnapshot = Effect.fn("Ops.importAndVerifyLegacySnapshot")(
  function* importAndVerifyLegacySnapshot(
    actor: string,
    scope: LegacyScope,
    decisions?: typeof LegacyDecisions.Type,
  ) {
    const importSummary = yield* importLegacySnapshot(
      yield* readLegacySnapshot(scope),
      actor,
      decisions,
    );

    return { importSummary, parity: yield* verifyLegacyParity(scope) };
  },
  dieOnDatabaseError,
);
