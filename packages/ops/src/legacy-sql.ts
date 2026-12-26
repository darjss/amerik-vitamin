import {
  Fulfillment,
  OrderSource,
  OrderStatus,
  PaymentMethod,
  PaymentTerms,
} from "@amerik/contracts";
import * as Schema from "effect/Schema";

export const LegacyCustomer = Schema.Struct({
  legacyId: Schema.Int,
  phone: Schema.NullOr(Schema.String),
  address: Schema.NullOr(Schema.String),
  createdAt: Schema.Date,
});

export const LegacyOrder = Schema.Struct({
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

export const LegacyPayment = Schema.Struct({
  legacyId: Schema.Int,
  legacyNumber: Schema.String,
  orderLegacyId: Schema.Int,
  amount: Schema.Int,
  method: PaymentMethod,
  providerRef: Schema.NullOr(Schema.String),
  createdAt: Schema.Date,
});

export const LegacyOrderLine = Schema.Struct({
  orderLegacyId: Schema.Int,
  legacyOrderNumber: Schema.String,
  legacySlug: Schema.String,
  quantity: Schema.Int,
  unitPrice: Schema.Int,
});

export type LegacyScope = "finished" | "all";

const IN_SCOPE = {
  finished: "o.deleted_at IS NULL AND o.status <> 'pending'",
  all: "o.deleted_at IS NULL",
} satisfies Record<LegacyScope, string>;

export const SELECT_CUSTOMERS_SQL = `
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

export const selectOrdersSql = (scope: LegacyScope) => `
  WITH paid AS (
    SELECT order_id, sum(amount) AS paid_amount
    FROM public.ecom_vit_payment
    WHERE status = 'success' AND deleted_at IS NULL
    GROUP BY order_id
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
      coalesce(paid.paid_amount, 0) >= o.total AS is_paid,
      coalesce(l.priced AND l.amount = o.total, false) AS manual,
      coalesce(l.priced, false) AS lines_priced,
      coalesce(l.amount, 0) AS line_amount
    FROM public.ecom_vit_order o
    LEFT JOIN public.ecom_vit_customer c ON c.phone = o.customer_phone
    LEFT JOIN paid ON paid.order_id = o.id
    LEFT JOIN line_totals l ON l.order_id = o.id
    WHERE ${IN_SCOPE[scope]}
  )
  SELECT
    id AS "legacyId",
    coalesce(nullif(btrim(order_number), ''), id::text) AS "legacyNumber",
    customer_legacy_id AS "customerLegacyId",
    customer_phone_normalized AS "customerPhone",
    status AS "legacyStatus",
    CASE
      WHEN status = 'created' AND is_paid AND total > 0 THEN 'paid'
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

export const selectPaymentsSql = (scope: LegacyScope) => `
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
  LEFT JOIN public.ecom_vit_khan_bank_credit k
    ON p.provider = 'transfer' AND k.payment_number = p.payment_number
  WHERE p.status = 'success'
    AND p.deleted_at IS NULL
    AND ${IN_SCOPE[scope]}
  ORDER BY p.id
`;

export const selectLinesSql = (scope: LegacyScope) => `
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
    AND ${IN_SCOPE[scope]}
    AND nullif(btrim(pr.slug), '') IS NOT NULL
  GROUP BY d.order_id, coalesce(nullif(btrim(o.order_number), ''), o.id::text), btrim(pr.slug)
  ORDER BY d.order_id, btrim(pr.slug)
`;

export const legacyOrderAggSql = (scope: LegacyScope) => `
  SELECT count(*)::int AS rows, coalesce(sum(o.total), 0)::int AS amount
  FROM public.ecom_vit_order o
  WHERE ${IN_SCOPE[scope]}
`;

export const legacyPaymentAggSql = (scope: LegacyScope) => `
  SELECT count(*)::int AS rows, coalesce(sum(p.amount), 0)::int AS amount
  FROM public.ecom_vit_payment p
  JOIN public.ecom_vit_order o ON o.id = p.order_id
  WHERE p.status = 'success'
    AND p.deleted_at IS NULL
    AND ${IN_SCOPE[scope]}
`;

export const legacyLineAggSql = (scope: LegacyScope) => `
  SELECT
    count(*)::int AS rows,
    coalesce(sum(quantity), 0)::int AS qty,
    coalesce(sum(quantity * unit_price), 0)::int AS subtotal
  FROM (
    SELECT
      sum(d.quantity)::int AS quantity,
      coalesce(max(d.price), 0)::int AS unit_price
    FROM public.ecom_vit_order_detail d
    JOIN public.ecom_vit_order o ON o.id = d.order_id
    JOIN public.ecom_vit_product pr ON pr.id = d.product_id
    WHERE d.deleted_at IS NULL
      AND ${IN_SCOPE[scope]}
      AND nullif(btrim(pr.slug), '') IS NOT NULL
    GROUP BY d.order_id, coalesce(nullif(btrim(o.order_number), ''), o.id::text), btrim(pr.slug)
  ) grouped
`;

export const SHOP_LINE_AGG_SQL = `
  SELECT
    count(*)::int AS rows,
    coalesce(sum(quantity), 0)::int AS qty,
    coalesce(sum(quantity * unit_price), 0)::int AS subtotal,
    count(product_id)::int AS resolved
  FROM shop.legacy_order_lines
`;
