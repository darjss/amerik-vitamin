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
import type { OrderEventData, OrderId as OrderIdType, ProductId } from "@amerik/contracts";
import { Database, dieOnDatabaseError, schema, schemaV22, transaction } from "@amerik/db";
import { eq, isNotNull, notInArray } from "drizzle-orm";
import * as Config from "effect/Config";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Schema from "effect/Schema";

const { customers, orderEvents, orders, payments, products, slugHistory } = schema;

const { legacyOrderLines } = schemaV22;

/** Actor tags written by automated legacy ingestion; any other actor signals a human transition. */
export const MIRROR_ACTOR = "legacy-mirror";

const LEGACY_IMPORT_ACTOR = "legacy-import";

const MIRROR_ACTORS = [MIRROR_ACTOR, LEGACY_IMPORT_ACTOR] as const;

/** Feature flag gating the temporary 2-minute mirror cron in `apps/api/src/index.ts`. */
export const legacyMirrorEnabled = Config.Boolean("LEGACY_MIRROR_ENABLED").pipe(
  Config.withDefault(false),
);

/**
 * Statuses Mom or the fulfillment pipeline owns in Admin v5. Once a mirrored
 * order enters any of these, the mirror never overwrites its fields.
 */
const PRESERVED_STATUSES = new Set<OrderStatus>([
  "ready_to_pack",
  "shipped",
  "delivered",
  "cancelled",
]);

const LegacyCustomer = Schema.Struct({
  legacyId: Schema.Int,
  phone: Schema.NullOr(Schema.String),
  address: Schema.NullOr(Schema.String),
  createdAt: Schema.Date,
});

const LegacyOrder = Schema.Struct({
  legacyId: Schema.Int,
  legacyNumber: Schema.String,
  customerLegacyId: Schema.Int,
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

const decodeRows = <S extends Schema.Top>(schemaDef: S) =>
  Schema.decodeUnknownEffect(Schema.Array(schemaDef));

// Strictly read-only SELECT statements against `public.ecom_vit_*`.
// No INSERT, UPDATE, or DELETE may ever target `public.*`.
const SELECT_CUSTOMERS_SQL = `
  SELECT
    id AS "legacyId",
    CASE WHEN phone::text ~ '^[0-9]{8}$' THEN phone::text END AS phone,
    nullif(btrim(address), '') AS address,
    created_at AT TIME ZONE 'UTC' AS "createdAt"
  FROM public.ecom_vit_customer
  WHERE deleted_at IS NULL
     OR phone IN (SELECT customer_phone FROM public.ecom_vit_order WHERE deleted_at IS NULL)
  ORDER BY id
`;

const SELECT_ORDERS_SQL = `
  WITH paid AS (
    SELECT DISTINCT order_id
    FROM public.ecom_vit_payment
    WHERE status = 'success' AND deleted_at IS NULL
  ),
  line_totals AS (
    SELECT
      order_id,
      bool_and(price IS NOT NULL) AS priced,
      sum(price * quantity) AS amount
    FROM public.ecom_vit_order_detail
    WHERE deleted_at IS NULL
    GROUP BY order_id
  ),
  classified AS (
    SELECT
      o.*,
      c.id AS customer_legacy_id,
      paid.order_id IS NOT NULL AS is_paid,
      coalesce(l.priced AND l.amount = o.total, false) AS manual,
      coalesce(l.priced, false) AS lines_priced,
      coalesce(l.amount, 0) AS line_amount
    FROM public.ecom_vit_order o
    JOIN public.ecom_vit_customer c ON c.phone = o.customer_phone
    LEFT JOIN paid ON paid.order_id = o.id
    LEFT JOIN line_totals l ON l.order_id = o.id
    WHERE o.deleted_at IS NULL
  )
  SELECT
    id AS "legacyId",
    coalesce(nullif(btrim(order_number), ''), id::text) AS "legacyNumber",
    customer_legacy_id AS "customerLegacyId",
    status AS "legacyStatus",
    CASE
      WHEN status = 'created' THEN 'cancelled'
      WHEN status = 'pending' AND created_at < '2026-10-15' THEN 'delivered'
      WHEN status = 'pending' AND is_paid THEN 'paid'
      WHEN status = 'pending' THEN 'new'
      WHEN status IN ('shipped', 'delivered') THEN 'delivered'
      WHEN status IN ('cancelled', 'refunded') THEN 'cancelled'
    END AS status,
    CASE WHEN manual THEN 'cod' ELSE 'prepay' END AS terms,
    CASE WHEN manual THEN 'messenger_human' ELSE 'web' END AS source,
    CASE
      WHEN delivery_provider IN ('tu-delivery', 'avidaa', 'self') THEN 'courier'
      WHEN delivery_provider = 'pick-up' THEN 'pickup'
    END AS fulfillment,
    nullif(btrim(address), '') AS address,
    nullif(btrim(notes), '') AS notes,
    CASE
      WHEN lines_priced THEN greatest(0, total - line_amount)::int
      ELSE 0
    END AS "deliveryFee",
    total::int AS total,
    created_at AT TIME ZONE 'UTC' AS "createdAt",
    greatest(created_at, updated_at) AT TIME ZONE 'UTC' AS "changedAt"
  FROM classified
  ORDER BY created_at, id
`;

const SELECT_PAYMENTS_SQL = `
  SELECT
    p.id AS "legacyId",
    coalesce(nullif(btrim(p.payment_number::text), ''), p.id::text) AS "legacyNumber",
    p.order_id AS "orderLegacyId",
    p.amount::int AS amount,
    p.provider AS method,
    CASE WHEN p.provider = 'qpay' THEN p.invoice_id ELSE k.fingerprint END AS "providerRef",
    greatest(p.created_at, p.updated_at) AT TIME ZONE 'UTC' AS "createdAt"
  FROM public.ecom_vit_payment p
  JOIN public.ecom_vit_order o ON o.id = p.order_id
  LEFT JOIN public.ecom_vit_khaan_consumed_transaction k
    ON p.provider = 'transfer' AND k.payment_number = p.payment_number
  WHERE p.status = 'success'
    AND p.deleted_at IS NULL
    AND o.deleted_at IS NULL
  ORDER BY p.id
`;

const SELECT_LINES_SQL = `
  SELECT
    d.order_id AS "orderLegacyId",
    coalesce(nullif(btrim(o.order_number), ''), o.id::text) AS "legacyOrderNumber",
    btrim(pr.slug) AS "legacySlug",
    sum(d.quantity)::int AS quantity,
    coalesce(max(d.price), 0)::int AS "unitPrice"
  FROM public.ecom_vit_order_detail d
  JOIN public.ecom_vit_order o ON o.id = d.order_id
  JOIN public.ecom_vit_product pr ON pr.id = d.product_id
  WHERE d.deleted_at IS NULL
    AND o.deleted_at IS NULL
    AND nullif(btrim(pr.slug), '') IS NOT NULL
  GROUP BY d.order_id, coalesce(nullif(btrim(o.order_number), ''), o.id::text), btrim(pr.slug)
  ORDER BY d.order_id, btrim(pr.slug)
`;

const readLegacySnapshot = Effect.fn("LegacyMirror.readLegacySnapshot")(
  function* readLegacySnapshot() {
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
  },
);

const mirrorCustomers = Effect.fn("LegacyMirror.mirrorCustomers")(function* mirrorCustomers(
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

  const known = new Map<number, (typeof existingRows)[number]>();

  for (const row of existingRows) {
    if (row.legacyId !== null) known.set(row.legacyId, row);
  }

  const freshCustomers = [];
  const changedCustomers = [];

  for (const row of legacyCustomers) {
    const current = known.get(row.legacyId);

    if (current === undefined) {
      freshCustomers.push({
        id: yield* newId(CustomerId),
        legacyId: row.legacyId,
        phone: row.phone,
        address: row.address,
        createdAt: row.createdAt,
      });
    } else if (current.phone !== row.phone || current.address !== row.address) {
      changedCustomers.push({ id: current.id, phone: row.phone, address: row.address });
    }
  }

  if (freshCustomers.length > 0) {
    yield* db.insert(customers).values(freshCustomers);
  }

  yield* Effect.forEach(changedCustomers, ({ id, phone, address }) =>
    db.update(customers).set({ phone, address }).where(eq(customers.id, id)),
  );

  const customerIds = new Map<number, CustomerId>();

  for (const row of existingRows) {
    if (row.legacyId !== null) customerIds.set(row.legacyId, row.id);
  }

  for (const row of freshCustomers) {
    customerIds.set(row.legacyId, row.id);
  }

  return {
    customerIds,
    customersUpserted: freshCustomers.length + changedCustomers.length,
  };
});

const mirrorOrders = Effect.fn("LegacyMirror.mirrorOrders")(function* mirrorOrders(
  legacyOrders: ReadonlyArray<typeof LegacyOrder.Type>,
  customerIds: ReadonlyMap<number, CustomerId>,
) {
  const db = yield* Database;

  const existingOrderRows = yield* db
    .select({
      legacyId: orders.legacyId,
      id: orders.id,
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

  const knownOrders = new Map<
    number,
    {
      readonly id: OrderIdType;
      readonly fields: {
        readonly customerId: CustomerId | null;
        readonly status: OrderStatus;
        readonly terms: typeof PaymentTerms.Type;
        readonly source: typeof OrderSource.Type;
        readonly fulfillment: typeof Fulfillment.Type;
        readonly address: string | null;
        readonly notes: string | null;
        readonly deliveryFee: number;
        readonly total: number;
      };
    }
  >();

  for (const { legacyId, id, ...fields } of existingOrderRows) {
    if (legacyId !== null) knownOrders.set(legacyId, { id, fields });
  }

  // Any event written by an actor other than the mirror or legacy-import marks
  // an order as owned by Admin v5 / Mom and freezes its mirrored fields.
  const humanEventRows = yield* db
    .select({ orderId: orderEvents.orderId })
    .from(orderEvents)
    .where(notInArray(orderEvents.actor, [...MIRROR_ACTORS]));

  const preservedOrderIds = new Set<OrderIdType>(humanEventRows.map((row) => row.orderId));

  const freshOrders = [];
  const changedOrders = [];
  const freshOrderLegacyIds = new Set<number>();
  const skippedPreservedIds = new Set<OrderIdType>();
  let ordersPreserved = 0;

  for (const row of legacyOrders) {
    const customerId = customerIds.get(row.customerLegacyId);

    if (customerId === undefined) {
      return yield* Effect.die(`legacy order ${row.legacyId} has no mirrored customer`);
    }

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

    const current = knownOrders.get(row.legacyId);

    if (current === undefined) {
      freshOrders.push({
        id: yield* newId(OrderId),
        legacyId: row.legacyId,
        legacyNumber: row.legacyNumber,
        createdAt: row.createdAt,
        ...fields,
      });
      freshOrderLegacyIds.add(row.legacyId);
    } else if (PRESERVED_STATUSES.has(current.fields.status) || preservedOrderIds.has(current.id)) {
      ordersPreserved += 1;
      skippedPreservedIds.add(current.id);
    } else if (!Equal.equals(current.fields, fields)) {
      changedOrders.push({ id: current.id, fields });
    }
  }

  // Single VALUES insert ordered by `createdAt, legacyId`: avoids burning identity
  // order numbers on conflicts and numbers orders chronologically.
  if (freshOrders.length > 0) {
    yield* db.insert(orders).values(freshOrders);
  }

  yield* Effect.forEach(changedOrders, ({ id, fields }) =>
    db.update(orders).set(fields).where(eq(orders.id, id)),
  );

  const orderIds = new Map<number, OrderIdType>();

  for (const row of existingOrderRows) {
    if (row.legacyId !== null) orderIds.set(row.legacyId, row.id);
  }

  for (const row of freshOrders) {
    orderIds.set(row.legacyId, row.id);
  }

  // Record initial mirror events for non-preserved orders, avoiding duplicates.
  const existingEventKeys = new Set(
    (yield* db
      .select({ orderId: orderEvents.orderId, type: orderEvents.type })
      .from(orderEvents)
      .where(eq(orderEvents.actor, MIRROR_ACTOR))).map(({ orderId, type }) => `${orderId} ${type}`),
  );

  const existingImportKeys = new Set(
    (yield* db
      .select({ orderId: orderEvents.orderId, type: orderEvents.type })
      .from(orderEvents)
      .where(eq(orderEvents.actor, LEGACY_IMPORT_ACTOR))).map(
      ({ orderId, type }) => `${orderId} ${type}`,
    ),
  );

  const freshEvents: Array<{
    readonly id: OrderEventId;
    readonly orderId: OrderIdType;
    readonly type: "placed" | "paid" | "shipped" | "delivered" | "cancelled";
    readonly actor: string;
    readonly data: OrderEventData | null;
    readonly createdAt: Date;
  }> = [];

  for (const row of legacyOrders) {
    const orderId = orderIds.get(row.legacyId);

    if (orderId === undefined) continue;

    if (!freshOrderLegacyIds.has(row.legacyId) && skippedPreservedIds.has(orderId)) continue;

    const finalEvents =
      row.status === "new" || row.status === "ready_to_pack"
        ? []
        : [
            {
              type: row.status,
              data: { legacyStatus: row.legacyStatus },
              createdAt: row.changedAt,
            },
          ];

    for (const event of [
      { type: "placed" as const, data: null, createdAt: row.createdAt },
      ...finalEvents,
    ]) {
      const key = `${orderId} ${event.type}`;

      if (existingEventKeys.has(key) || existingImportKeys.has(key)) continue;

      freshEvents.push({
        id: yield* newId(OrderEventId),
        orderId,
        actor: MIRROR_ACTOR,
        ...event,
      });
    }
  }

  if (freshEvents.length > 0) {
    yield* db.insert(orderEvents).values(freshEvents);
  }

  return {
    orderIds,
    ordersInserted: freshOrders.length,
    ordersUpdated: changedOrders.length,
    ordersPreserved,
  };
});

const mirrorPayments = Effect.fn("LegacyMirror.mirrorPayments")(function* mirrorPayments(
  legacyPayments: ReadonlyArray<typeof LegacyPayment.Type>,
  orderIds: ReadonlyMap<number, OrderIdType>,
) {
  const db = yield* Database;
  const paymentRows = [];

  for (const row of legacyPayments) {
    const orderId = orderIds.get(row.orderLegacyId);

    if (orderId === undefined) {
      return yield* Effect.die(
        `legacy payment ${row.legacyId} references missing order ${row.orderLegacyId}`,
      );
    }

    paymentRows.push({
      id: yield* newId(PaymentId),
      orderId,
      amount: row.amount,
      method: row.method,
      providerRef: row.providerRef,
      actor: MIRROR_ACTOR,
      legacyId: row.legacyId,
      legacyNumber: row.legacyNumber,
      createdAt: row.createdAt,
    });
  }

  if (paymentRows.length === 0) return 0;

  const inserted = yield* db
    .insert(payments)
    .values(paymentRows)
    .onConflictDoNothing()
    .returning({ id: payments.id });

  return inserted.length;
});

const mirrorLines = Effect.fn("LegacyMirror.mirrorLines")(function* mirrorLines(
  legacyLines: ReadonlyArray<typeof LegacyOrderLine.Type>,
  orderIds: ReadonlyMap<number, OrderIdType>,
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

  const lineRows = [];
  let unresolvedLines = 0;

  for (const row of legacyLines) {
    const productId =
      productBySlug.get(row.legacySlug) ?? historyBySlug.get(row.legacySlug) ?? null;

    if (productId === null) unresolvedLines += 1;

    lineRows.push({
      id: yield* newId(LegacyOrderLineId),
      legacyOrderNumber: row.legacyOrderNumber,
      orderId: orderIds.get(row.orderLegacyId) ?? null,
      legacySlug: row.legacySlug,
      productId,
      quantity: row.quantity,
      unitPrice: row.unitPrice,
      // Unknown legacy cost stays NULL; DB CHECK rejects 0.
      unitCost: null,
      importedAt,
    });
  }

  if (lineRows.length === 0) return { linesInserted: 0, unresolvedLines: 0 };

  const inserted = yield* db
    .insert(legacyOrderLines)
    .values(lineRows)
    .onConflictDoNothing({
      target: [legacyOrderLines.legacyOrderNumber, legacyOrderLines.legacySlug],
    })
    .returning({ id: legacyOrderLines.id });

  return { linesInserted: inserted.length, unresolvedLines };
});

/**
 * Copies live Messenger and website orders from read-only `public.ecom_vit_*`
 * tables into `shop.*` inside one transaction. Safe to run every 2 minutes:
 * idempotent on re-run, never burns order sequence numbers, and never
 * overwrites orders already transitioned in Admin v5.
 */
export const runLegacyOrderMirror = Effect.fn("LegacyMirror.runLegacyOrderMirror")(
  function* runLegacyOrderMirror() {
    const legacy = yield* readLegacySnapshot();

    return yield* transaction(
      Effect.gen(function* applyMirror() {
        const { customerIds, customersUpserted } = yield* mirrorCustomers(legacy.customers);

        const { orderIds, ordersInserted, ordersUpdated, ordersPreserved } = yield* mirrorOrders(
          legacy.orders,
          customerIds,
        );

        const paymentsInserted = yield* mirrorPayments(legacy.payments, orderIds);

        const { linesInserted, unresolvedLines } = yield* mirrorLines(legacy.lines, orderIds);

        return {
          customersUpserted,
          ordersInserted,
          ordersUpdated,
          ordersPreserved,
          paymentsInserted,
          linesInserted,
          unresolvedLines,
        };
      }),
    );
  },
  dieOnDatabaseError,
);
