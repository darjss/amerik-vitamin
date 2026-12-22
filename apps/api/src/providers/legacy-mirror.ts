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
import { and, eq, isNull, isNotNull, notInArray, notExists, inArray } from "drizzle-orm";
import * as Config from "effect/Config";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Schema from "effect/Schema";

const { customers, orderEvents, orders, payments, products, slugHistory } = schema;

const { legacyOrderLines, orderLines, deliveryDispatches } = schema;

export const MIRROR_ACTOR = "legacy-mirror";

const LEGACY_IMPORT_ACTOR = "legacy-import";

const MIRROR_ACTORS = [MIRROR_ACTOR, LEGACY_IMPORT_ACTOR];

export const legacyMirrorEnabled = Config.Boolean("LEGACY_MIRROR_ENABLED").pipe(
  Config.withDefault(false),
);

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

const decodeRows = <S extends Schema.Top>(schemaDef: S) =>
  Schema.decodeUnknownEffect(Schema.Array(schemaDef));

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
    SELECT order_id,sum(amount) AS paid_amount
    FROM public.ecom_vit_payment
    WHERE status = 'success' AND deleted_at IS NULL GROUP BY order_id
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
      nullif(btrim(o.source), '') AS legacy_source,
      c.id AS customer_legacy_id,
      CASE WHEN o.customer_phone::text ~ '^[0-9]{8}$' THEN o.customer_phone::text END AS customer_phone_normalized,
      coalesce(paid.paid_amount,0) >= o.total AS is_paid,
      coalesce(l.priced AND l.amount = o.total, false) AS manual,
      coalesce(l.priced, false) AS lines_priced,
      coalesce(l.amount, 0) AS line_amount
    FROM public.ecom_vit_order o
    LEFT JOIN public.ecom_vit_customer c ON c.phone = o.customer_phone
    LEFT JOIN paid ON paid.order_id = o.id
    LEFT JOIN line_totals l ON l.order_id = o.id
    WHERE o.deleted_at IS NULL
  )
  SELECT
    id AS "legacyId",
    coalesce(nullif(btrim(order_number), ''), id::text) AS "legacyNumber",
    customer_legacy_id AS "customerLegacyId",
    customer_phone_normalized AS "customerPhone",
    status AS "legacyStatus",
    CASE
      WHEN status = 'created' THEN 'cancelled'
      WHEN status = 'pending' AND is_paid THEN 'paid'
      WHEN status = 'pending' THEN 'new'
      WHEN status IN ('shipped', 'delivered') THEN 'delivered'
      WHEN status IN ('cancelled', 'refunded') THEN 'cancelled'
    END AS status,
    CASE
      WHEN legacy_source IN ('messenger', 'admin') THEN 'cod'
      WHEN legacy_source = 'web' THEN 'prepay'
      WHEN manual THEN 'cod'
      ELSE 'prepay'
    END AS terms,
    CASE
      WHEN legacy_source = 'messenger' THEN 'messenger_bot'
      WHEN legacy_source = 'admin' THEN 'messenger_human'
      WHEN legacy_source = 'web' THEN 'web'
      WHEN manual THEN 'messenger_human'
      ELSE 'web'
    END AS source,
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

  return { customerIds, customersUpserted: fresh.length + changed.length };
});

const mirrorOrders = Effect.fn("LegacyMirror.mirrorOrders")(function* mirrorOrders(
  legacyOrders: ReadonlyArray<typeof LegacyOrder.Type>,
  customerIds: ReadonlyMap<number, CustomerId>,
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

  const known = new Map(existing.map(({ id, legacyId, ...fields }) => [legacyId, { id, fields }]));

  const human = db
    .select({ id: orderEvents.orderId })
    .from(orderEvents)
    .where(and(eq(orderEvents.orderId, orders.id), notInArray(orderEvents.actor, MIRROR_ACTORS)));

  const pending = db
    .select({ id: deliveryDispatches.orderId })
    .from(deliveryDispatches)
    .where(
      and(eq(deliveryDispatches.orderId, orders.id), eq(deliveryDispatches.status, "pending")),
    );

  const mutable = and(
    notInArray(orders.status, [...PRESERVED_STATUSES]),
    notExists(human),
    notExists(pending),
  );

  const entries = yield* Effect.forEach(legacyOrders, (row) =>
    Effect.gen(function* prepare() {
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
        customerLegacyId !== null
          ? (customerIds.get(customerLegacyId) ?? null)
          : customerPhone !== null
            ? (customerByPhone.get(customerPhone) ?? null)
            : null;

      const current = known.get(legacyId);
      const fields = { ...rest, customerId };

      return {
        id: current?.id ?? (yield* newId(OrderId)),
        legacyId,
        legacyNumber,
        createdAt,
        changedAt,
        legacyStatus,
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

  yield* fresh.length === 0 ? Effect.void : db.insert(orders).values(fresh);

  const open = entries.filter(
    (row) => row.current !== undefined && !PRESERVED_STATUSES.has(row.current.fields.status),
  );

  const locked = yield* db
    .select({ id: orders.id })
    .from(orders)
    .where(
      and(
        inArray(
          orders.id,
          open.map((row) => row.id),
        ),
        mutable,
      ),
    )
    .orderBy(orders.id)
    .for("update");

  const eligible = new Set([...fresh, ...locked].map((row) => row.id));

  const changes = open.filter(
    (row) => eligible.has(row.id) && !Equal.equals(row.current?.fields, row.fields),
  );

  const updates = yield* Effect.forEach(changes, ({ id, fields }) =>
    db
      .update(orders)
      .set(fields)
      .where(and(eq(orders.id, id), mutable))
      .returning({ id: orders.id }),
  );

  const events = yield* db
    .select({ orderId: orderEvents.orderId, type: orderEvents.type })
    .from(orderEvents)
    .where(inArray(orderEvents.actor, MIRROR_ACTORS));

  const keys = new Set(events.map((event) => `${event.orderId} ${event.type}`));
  const rows: Array<typeof orderEvents.$inferInsert> = [];

  for (const { id: orderId, createdAt, changedAt, legacyStatus, fields } of entries.filter((row) =>
    eligible.has(row.id),
  )) {
    const status = fields.status;

    const types: Array<typeof orderEvents.$inferInsert.type> =
      status === "new" || status === "ready_to_pack" ? ["placed"] : ["placed", status];

    for (const type of types.filter((value) => !keys.has(`${orderId} ${value}`))) {
      rows.push({
        id: yield* newId(OrderEventId),
        orderId,
        actor: MIRROR_ACTOR,
        type,
        data: type === "placed" ? null : { legacyStatus },
        createdAt: type === "placed" ? createdAt : changedAt,
      });
    }
  }

  yield* rows.length === 0 ? Effect.void : db.insert(orderEvents).values(rows);

  return {
    orderIds: new Map(entries.map((row) => [row.legacyId, row.id])),
    eligible,
    ordersInserted: fresh.length,
    ordersUpdated: updates.flat().length,
    ordersPreserved: entries.length - eligible.size,
  };
});

const mirrorPayments = Effect.fn("LegacyMirror.mirrorPayments")(function* mirrorPayments(
  legacyPayments: ReadonlyArray<typeof LegacyPayment.Type>,
  orderIds: ReadonlyMap<number, OrderId>,
) {
  const db = yield* Database;
  const paymentRows = [];

  for (const row of legacyPayments) {
    const orderId = yield* Effect.fromNullishOr(orderIds.get(row.orderLegacyId)).pipe(Effect.orDie);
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

const mirrorLines = Effect.fn("LegacyMirror.mirrorLines")(function* mirrorLines(
  legacyLines: ReadonlyArray<typeof LegacyOrderLine.Type>,
  eligible: ReadonlySet<OrderId>,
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

  const lineRows = [];
  let unresolvedLines = 0;

  for (const row of legacyLines) {
    const productId =
      productBySlug.get(row.legacySlug) ?? historyBySlug.get(row.legacySlug) ?? null;

    unresolvedLines += Number(productId === null);

    lineRows.push({
      id: yield* newId(LegacyOrderLineId),
      legacyOrderNumber: row.legacyOrderNumber,
      orderId: orderIds.get(row.orderLegacyId) ?? null,
      legacySlug: row.legacySlug,
      productId,
      quantity: row.quantity,
      unitPrice: row.unitPrice,

      unitCost: null,
      importedAt,
    });
  }

  const missing = yield* db
    .select({ id: legacyOrderLines.id, slug: legacyOrderLines.legacySlug })
    .from(legacyOrderLines)
    .where(
      and(isNull(legacyOrderLines.productId), inArray(legacyOrderLines.orderId, [...eligible])),
    );

  yield* Effect.forEach(
    missing,
    ({ id, slug }) => {
      const productId = productBySlug.get(slug) ?? historyBySlug.get(slug);

      return productId === undefined
        ? Effect.void
        : db
            .update(legacyOrderLines)
            .set({ productId })
            .where(and(eq(legacyOrderLines.id, id), isNull(legacyOrderLines.productId)))
            .pipe(Effect.asVoid);
    },
    { discard: true },
  );

  const resolved = lineRows.flatMap(({ orderId, productId, quantity, unitPrice }) =>
    orderId !== null && productId !== null && eligible.has(orderId)
      ? [{ orderId, productId, quantity, unitPrice }]
      : [],
  );

  const grouped = Map.groupBy(resolved, (line) => `${line.orderId}:${line.productId}`);

  const bottles = Array.from(grouped.values(), (lines) => ({
    ...lines[0],
    quantity: lines.reduce((count, line) => count + line.quantity, 0),
  }));

  yield* bottles.length === 0
    ? Effect.void
    : db
        .insert(orderLines)
        .values(bottles)
        .onConflictDoNothing({ target: [orderLines.orderId, orderLines.productId] });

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

  return { linesInserted: inserted.length, unresolvedLines };
});

export const runLegacyOrderMirror = Effect.fn("LegacyMirror.runLegacyOrderMirror")(
  function* runLegacyOrderMirror() {
    const legacy = yield* readLegacySnapshot();

    return yield* transaction(
      Effect.gen(function* applyMirror() {
        const { customerIds, customersUpserted } = yield* mirrorCustomers(legacy.customers);

        const { orderIds, eligible, ordersInserted, ordersUpdated, ordersPreserved } =
          yield* mirrorOrders(legacy.orders, customerIds);

        const paymentsInserted = yield* mirrorPayments(legacy.payments, orderIds);

        const { linesInserted, unresolvedLines } = yield* mirrorLines(
          legacy.lines,
          eligible,
          orderIds,
        );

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
