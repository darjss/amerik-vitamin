import {
  CustomerId,
  LegacyOrderLineId,
  newId,
  OrderEventId,
  OrderId,
  PaymentId,
  type ProductId,
} from "@amerik/contracts";
import { Database, schema } from "@amerik/db";
import { and, eq, inArray, isNotNull, isNull, type SQL } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import {
  LegacyCustomer,
  LegacyOrder,
  LegacyOrderLine,
  LegacyPayment,
  type LegacyScope,
  SELECT_CUSTOMERS_SQL,
  selectLinesSql,
  selectOrdersSql,
  selectPaymentsSql,
} from "./legacy-sql.ts";

const { customers, orderEvents, orderLines, orders, payments, products, slugHistory } = schema;

const { legacyOrderLines } = schema;

type Contact = Pick<typeof LegacyCustomer.Type, "phone" | "address">;

type LegacyIds<Id> = ReadonlyMap<number | null, Id>;

export const readLegacySnapshot = Effect.fn("Ops.readLegacySnapshot")(function* readLegacySnapshot(
  scope: LegacyScope,
) {
  const db = yield* Database;
  const rawCustomers = yield* db.$client.unsafe(SELECT_CUSTOMERS_SQL);
  const rawOrders = yield* db.$client.unsafe(selectOrdersSql(scope));
  const rawPayments = yield* db.$client.unsafe(selectPaymentsSql(scope));
  const rawLines = yield* db.$client.unsafe(selectLinesSql(scope));

  return {
    customers: yield* Schema.decodeUnknownEffect(Schema.Array(LegacyCustomer))(rawCustomers),
    orders: yield* Schema.decodeUnknownEffect(Schema.Array(LegacyOrder))(rawOrders),
    payments: yield* Schema.decodeUnknownEffect(Schema.Array(LegacyPayment))(rawPayments),
    lines: yield* Schema.decodeUnknownEffect(Schema.Array(LegacyOrderLine))(rawLines),
  };
});

export const saveLegacyCustomers = Effect.fn("Ops.saveLegacyCustomers")(
  function* saveLegacyCustomers(
    legacyCustomers: ReadonlyArray<typeof LegacyCustomer.Type>,
    reconcile: (current: Contact, legacy: Contact) => Contact,
  ) {
    const db = yield* Database;

    const existing = yield* db
      .select({
        id: customers.id,
        legacyId: customers.legacyId,
        phone: customers.phone,
        address: customers.address,
      })
      .from(customers)
      .where(isNotNull(customers.legacyId));

    const known = new Map(existing.map((row) => [row.legacyId, row]));

    const fresh = yield* Effect.forEach(
      legacyCustomers.filter((row) => !known.has(row.legacyId)),
      (row) => Effect.map(newId(CustomerId), (id) => ({ ...row, id })),
    );

    const changed = legacyCustomers.flatMap((row) => {
      const current = known.get(row.legacyId);
      const { phone, address } = reconcile(current ?? row, row);

      return current !== undefined && (current.phone !== phone || current.address !== address)
        ? [{ id: current.id, phone, address }]
        : [];
    });

    yield* fresh.length === 0 ? Effect.void : db.insert(customers).values(fresh);
    yield* Effect.forEach(changed, ({ id, phone, address }) =>
      db.update(customers).set({ phone, address }).where(eq(customers.id, id)),
    );

    return {
      customerIds: new Map([...existing, ...fresh].map((row) => [row.legacyId, row.id])),
      inserted: fresh.length,
      updated: changed.length,
    };
  },
);

const customersWithPhones = Effect.fn("Ops.customersWithPhones")(function* customersWithPhones(
  phones: ReadonlyArray<string>,
) {
  const db = yield* Database;

  const rows =
    phones.length === 0
      ? []
      : yield* db
          .select({ id: customers.id, phone: customers.phone })
          .from(customers)
          .where(inArray(customers.phone, phones));

  return rows.map((row) => [row.phone, row.id] as const);
});

const customersOfOrphanOrders = Effect.fn("Ops.customersOfOrphanOrders")(
  function* customersOfOrphanOrders(legacyOrders: ReadonlyArray<typeof LegacyOrder.Type>) {
    const db = yield* Database;

    const orphans = legacyOrders.flatMap((row) =>
      row.customerLegacyId === null && row.customerPhone !== null
        ? [{ phone: row.customerPhone, address: row.address, createdAt: row.createdAt }]
        : [],
    );

    const byPhone = Map.groupBy(orphans, (row) => row.phone);
    const existing = new Map(yield* customersWithPhones([...byPhone.keys()]));

    const missing = yield* Effect.forEach(
      [...byPhone].filter(([phone]) => !existing.has(phone)),
      ([, [row]]) => Effect.map(newId(CustomerId), (id) => ({ ...row, id, legacyId: null })),
    );

    yield* missing.length === 0
      ? Effect.void
      : db.insert(customers).values(missing).onConflictDoNothing({ target: customers.phone });

    return new Map([...existing, ...(yield* customersWithPhones(missing.map((row) => row.phone)))]);
  },
);

export const insertNewLegacyOrders = Effect.fn("Ops.insertNewLegacyOrders")(
  function* insertNewLegacyOrders(
    legacyOrders: ReadonlyArray<typeof LegacyOrder.Type>,
    customerIds: LegacyIds<CustomerId>,
  ) {
    const db = yield* Database;
    const customerByPhone = yield* customersOfOrphanOrders(legacyOrders);

    const existing = yield* db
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
      existing.map(({ id, legacyId, ...fields }) => [legacyId, { id, fields }]),
    );

    const entries = yield* Effect.forEach(legacyOrders, (row) =>
      Effect.gen(function* prepareOrder() {
        const {
          customerLegacyId,
          customerPhone,
          legacyId,
          legacyNumber,
          createdAt,
          changedAt,
          legacyStatus,
          ...rest
        } = row;

        const customerId =
          customerLegacyId === null
            ? customerByPhone.get(customerPhone)
            : customerIds.get(customerLegacyId);

        const current = known.get(legacyId);

        return {
          id: current?.id ?? (yield* newId(OrderId)),
          legacyId,
          legacyNumber,
          legacyStatus,
          createdAt,
          changedAt,
          fields: { ...rest, customerId: customerId ?? null },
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

    yield* fresh.length === 0 ? Effect.void : db.insert(orders).values(fresh);

    return { entries, fresh, orderIds: new Map(entries.map((row) => [row.legacyId, row.id])) };
  },
);

type LegacyOrderEntry = Effect.Success<ReturnType<typeof insertNewLegacyOrders>>["entries"][number];

export const insertMissingOrderEvents = Effect.fn("Ops.insertMissingOrderEvents")(
  function* insertMissingOrderEvents(input: {
    readonly entries: ReadonlyArray<LegacyOrderEntry>;
    readonly actor: string;
    readonly recordedBy: ReadonlyArray<string>;
  }) {
    const db = yield* Database;

    const recorded = yield* db
      .select({ orderId: orderEvents.orderId, type: orderEvents.type })
      .from(orderEvents)
      .where(inArray(orderEvents.actor, input.recordedBy));

    const keys = new Set(recorded.map((event) => `${event.orderId} ${event.type}`));

    const missing = input.entries.flatMap((entry) => {
      const { status } = entry.fields;

      const types: ReadonlyArray<typeof orderEvents.$inferInsert.type> =
        status === "new" || status === "ready_to_pack" ? ["placed"] : ["placed", status];

      return types.flatMap((type) =>
        keys.has(`${entry.id} ${type}`)
          ? []
          : [
              {
                orderId: entry.id,
                actor: input.actor,
                type,
                data: type === "placed" ? null : { legacyStatus: entry.legacyStatus },
                createdAt: type === "placed" ? entry.createdAt : entry.changedAt,
              },
            ],
      );
    });

    const rows = yield* Effect.forEach(missing, (event) =>
      Effect.map(newId(OrderEventId), (id) => ({ ...event, id })),
    );

    yield* rows.length === 0 ? Effect.void : db.insert(orderEvents).values(rows);

    return rows.length;
  },
);

export const insertLegacyPayments = Effect.fn("Ops.insertLegacyPayments")(
  function* insertLegacyPayments(
    legacyPayments: ReadonlyArray<typeof LegacyPayment.Type>,
    orderIds: LegacyIds<OrderId>,
    actor: string,
  ) {
    const db = yield* Database;

    const rows = yield* Effect.forEach(legacyPayments, ({ orderLegacyId, ...payment }) =>
      Effect.gen(function* preparePayment() {
        const orderId = yield* Effect.fromNullishOr(orderIds.get(orderLegacyId)).pipe(Effect.orDie);

        return { ...payment, id: yield* newId(PaymentId), orderId, actor };
      }),
    );

    const inserted =
      rows.length === 0
        ? []
        : yield* db
            .insert(payments)
            .values(rows)
            .onConflictDoNothing()
            .returning({ id: payments.id });

    return inserted.length;
  },
);

export const prepareLegacyLines = Effect.fn("Ops.prepareLegacyLines")(function* prepareLegacyLines(
  legacyLines: ReadonlyArray<typeof LegacyOrderLine.Type>,
  orderIds: LegacyIds<OrderId>,
) {
  const db = yield* Database;
  const importedAt = DateTime.toDateUtc(yield* DateTime.now);
  const current = yield* db.select({ id: products.id, slug: products.slug }).from(products);

  const renamed = yield* db
    .select({ id: slugHistory.productId, slug: slugHistory.slug })
    .from(slugHistory);

  const productBySlug = new Map([...renamed, ...current].map((row) => [row.slug, row.id]));

  const lines = yield* Effect.forEach(legacyLines, ({ orderLegacyId, ...line }) =>
    Effect.map(newId(LegacyOrderLineId), (id) => ({
      ...line,
      id,
      orderId: orderIds.get(orderLegacyId) ?? null,
      productId: productBySlug.get(line.legacySlug) ?? null,
      unitCost: null,
      importedAt,
    })),
  );

  return {
    lines,
    productBySlug,
    unresolved: lines.filter((line) => line.productId === null).length,
  };
});

type LegacyLine = Effect.Success<ReturnType<typeof prepareLegacyLines>>["lines"][number];

export const backfillLegacyLineProducts = Effect.fn("Ops.backfillLegacyLineProducts")(
  function* backfillLegacyLineProducts(
    productBySlug: ReadonlyMap<string, ProductId>,
    within?: SQL,
  ) {
    const db = yield* Database;

    const unresolved = yield* db
      .select({ id: legacyOrderLines.id, slug: legacyOrderLines.legacySlug })
      .from(legacyOrderLines)
      .where(and(isNull(legacyOrderLines.productId), within));

    const resolvable = unresolved.flatMap(({ id, slug }) => {
      const productId = productBySlug.get(slug);

      return productId === undefined ? [] : [{ id, productId }];
    });

    const updated = yield* Effect.forEach(resolvable, ({ id, productId }) =>
      db
        .update(legacyOrderLines)
        .set({ productId })
        .where(and(eq(legacyOrderLines.id, id), isNull(legacyOrderLines.productId)))
        .returning({ id: legacyOrderLines.id }),
    );

    return updated.flat().length;
  },
);

export const insertResolvedOrderLines = Effect.fn("Ops.insertResolvedOrderLines")(
  function* insertResolvedOrderLines(lines: ReadonlyArray<LegacyLine>) {
    const db = yield* Database;

    const resolved = lines.flatMap(({ orderId, productId, quantity, unitPrice }) =>
      orderId !== null && productId !== null ? [{ orderId, productId, quantity, unitPrice }] : [],
    );

    const grouped = Map.groupBy(resolved, (line) => `${line.orderId}:${line.productId}`);

    const rows = Array.from(grouped.values(), (group) => ({
      ...group[0],
      quantity: group.reduce((total, line) => total + line.quantity, 0),
    }));

    yield* rows.length === 0
      ? Effect.void
      : db
          .insert(orderLines)
          .values(rows)
          .onConflictDoNothing({ target: [orderLines.orderId, orderLines.productId] });
  },
);

export const insertLegacyLines = Effect.fn("Ops.insertLegacyLines")(function* insertLegacyLines(
  lines: ReadonlyArray<LegacyLine>,
) {
  const db = yield* Database;

  const inserted =
    lines.length === 0
      ? []
      : yield* db
          .insert(legacyOrderLines)
          .values([...lines])
          .onConflictDoNothing({
            target: [legacyOrderLines.legacyOrderNumber, legacyOrderLines.legacySlug],
          })
          .returning({ id: legacyOrderLines.id });

  return inserted.length;
});
