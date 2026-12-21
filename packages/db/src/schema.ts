import {
  Fulfillment,
  OrderEventType,
  OrderSource,
  OrderStatus,
  PaymentMethod,
  PaymentTerms,
  ProductForm,
  StockMoveReason,
} from "@amerik/contracts";
import type {
  AmazonOrderNumber,
  BankTransactionId,
  BrandId,
  CategoryId,
  CustomerId,
  OrderEventData,
  OrderEventId,
  OrderId,
  OrderNumber,
  OutboxId,
  PaymentId,
  ProductId,
  ProductLabel,
  QPayInvoiceId,
  StockMoveId,
  SupplierOrderId,
  UserId,
} from "@amerik/contracts";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * Every v2 table lives in this Postgres schema. vit-store's `ecom_vit_*`
 * tables share the database in `public` and are never touched.
 *
 * Rules behind these tables: docs/COMMERCE-RULES.md. Ids come from
 * `@amerik/contracts` (UUIDv7, made in the app), and so do times: no column
 * defaults to `now()`, because `TestClock` can't move the database's clock.
 */
export const shop = pgSchema("shop");

export const productForm = shop.enum("product_form", ProductForm.literals);

export const orderStatus = shop.enum("order_status", OrderStatus.literals);

export const paymentTerms = shop.enum("payment_terms", PaymentTerms.literals);

export const orderSource = shop.enum("order_source", OrderSource.literals);

export const fulfillment = shop.enum("fulfillment", Fulfillment.literals);

export const paymentMethod = shop.enum("payment_method", PaymentMethod.literals);

export const orderEventType = shop.enum("order_event_type", OrderEventType.literals);

export const stockMoveReason = shop.enum("stock_move_reason", StockMoveReason.literals);

export const outboxKind = shop.enum("outbox_kind", [
  "order_placed",
  "order_paid",
  "unmatched_transfer",
  "oversold",
  "capi_purchase",
  "wesend_sms",
  "restock_waitlist",
  "packing_shortage",
  "iphone_heartbeat_alert",
  "daily_digest",
  "bot_handoff",
  "messenger_order_created",
  "order_dispatched",
  "abandoned_pay_reminder",
]);

export const deliveryProvider = shop.enum("delivery_provider", [
  "tu_delivery",
  "local_courier",
  "pickup",
]);

export const brands = shop.table("brands", {
  id: uuid("id").$type<BrandId>().primaryKey(),
  name: text("name").notNull().unique(),
  slug: text("slug").notNull().unique(),
  logo: text("logo"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
});

export const categories = shop.table("categories", {
  id: uuid("id").$type<CategoryId>().primaryKey(),
  name: text("name").notNull().unique(),
  slug: text("slug").notNull().unique(),
  position: integer("position").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
});

/** One sellable SKU (ADR 0003). `stock` and `cost` are null until counted or received. */
export const products = shop.table(
  "products",
  {
    id: uuid("id").$type<ProductId>().primaryKey(),
    brandId: uuid("brand_id")
      .$type<BrandId>()
      .notNull()
      .references(() => brands.id),
    categoryId: uuid("category_id")
      .$type<CategoryId>()
      .notNull()
      .references(() => categories.id),
    line: text("line").notNull(),
    potency: text("potency"),
    count: integer("count").notNull(),
    form: productForm("form").notNull(),
    flavor: text("flavor"),
    base: text("base"),
    name: text("name").notNull(),
    nameMn: text("name_mn").notNull(),
    slug: text("slug").notNull().unique(),
    price: integer("price").notNull(),
    stock: integer("stock"),
    cost: integer("cost"),
    asin: text("asin").unique(),
    gtin: text("gtin").unique(),
    servingSize: integer("serving_size"),
    servings: integer("servings"),
    dailyUnits: integer("daily_units"),
    images: text("images")
      .array()
      .notNull()
      .default(sql`'{}'`),
    description: text("description"),
    label: jsonb("label").$type<ProductLabel>(),
    weightGrams: integer("weight_grams"),
    active: boolean("active").notNull().default(true),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    unique("products_identity")
      .on(
        table.brandId,
        table.line,
        table.potency,
        table.count,
        table.form,
        table.flavor,
        table.base,
      )
      .nullsNotDistinct(),
    // The bot and her lists show brand and name together, so each pair is unique.
    unique("products_name").on(table.brandId, table.name),
    unique("products_name_mn").on(table.brandId, table.nameMn),
    index("products_category_idx").on(table.categoryId),
    index("products_name_trgm_idx").using("gin", table.name.op("gin_trgm_ops")),
    index("products_name_mn_trgm_idx").using("gin", table.nameMn.op("gin_trgm_ops")),
    index("products_line_trgm_idx").using("gin", table.line.op("gin_trgm_ops")),
    check("products_price_check", sql`${table.price} >= 0`),
    check("products_count_check", sql`${table.count} > 0`),
    check(
      "products_weight_grams_check",
      sql`${table.weightGrams} IS NULL OR ${table.weightGrams} > 0`,
    ),
  ],
);

/** Related / interchangeable SKUs (same benefit, different count/potency/brand). */
export const productTwins = shop.table(
  "product_twins",
  {
    productId: uuid("product_id")
      .$type<ProductId>()
      .notNull()
      .references(() => products.id),
    twinProductId: uuid("twin_product_id")
      .$type<ProductId>()
      .notNull()
      .references(() => products.id),
    priority: integer("priority").notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.productId, table.twinProductId] }),
    index("product_twins_twin_idx").on(table.twinProductId),
    check("product_twins_distinct_check", sql`${table.productId} <> ${table.twinProductId}`),
  ],
);

/**
 * Single-row operational config (Scar #10, Decisions #2 & #10). Holds the
 * flat delivery fee, Ulaanbaatar dispatch cutoff, Khan Bank receiving account,
 * and bundle discounts so UI, bot, and API never hardcode them.
 */
export const storeConfig = shop.table(
  "store_config",
  {
    id: integer("id").primaryKey().default(1),
    deliveryFee: integer("delivery_fee").notNull(),
    cutoffHourUb: integer("cutoff_hour_ub").notNull(),
    cutoffMinuteUb: integer("cutoff_minute_ub").notNull(),
    khanAccount: text("khan_account").notNull(),
    khanAccountFull: text("khan_account_full"),
    khanAccountName: text("khan_account_name"),
    bundle2DiscountPct: integer("bundle_2_discount_pct").notNull().default(8),
    bundle3DiscountPct: integer("bundle_3_discount_pct").notNull().default(12),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    check("store_config_singleton_check", sql`${table.id} = 1`),
    check("store_config_delivery_fee_check", sql`${table.deliveryFee} >= 0`),
    check("store_config_cutoff_hour_ub_check", sql`${table.cutoffHourUb} BETWEEN 0 AND 23`),
    check("store_config_cutoff_minute_ub_check", sql`${table.cutoffMinuteUb} BETWEEN 0 AND 59`),
  ],
);

/** Every slug a product used to have. Each one 301s to the product. */
export const slugHistory = shop.table("slug_history", {
  slug: text("slug").primaryKey(),
  productId: uuid("product_id")
    .$type<ProductId>()
    .notNull()
    .references(() => products.id),
});

export const customers = shop.table(
  "customers",
  {
    id: uuid("id").$type<CustomerId>().primaryKey(),
    phone: text("phone").unique(),
    name: text("name"),
    address: text("address"),
    legacyId: integer("legacy_id").unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [check("customers_phone_check", sql`${table.phone} ~ '^[0-9]{8}$'`)],
);

/** Balance is total minus the sum of payments, computed on read. */
export const orders = shop.table(
  "orders",
  {
    id: uuid("id").$type<OrderId>().primaryKey(),
    number: integer("number")
      .$type<OrderNumber>()
      .notNull()
      .unique()
      .generatedAlwaysAsIdentity({ startWith: 10000 }),
    customerId: uuid("customer_id")
      .$type<CustomerId>()
      .references(() => customers.id),
    status: orderStatus("status").notNull(),
    terms: paymentTerms("terms").notNull(),
    source: orderSource("source").notNull(),
    fulfillment: fulfillment("fulfillment").notNull(),
    address: text("address"),
    notes: text("notes"),
    deliveryFee: integer("delivery_fee").notNull(),
    total: integer("total").notNull(),
    deliveryZone: text("delivery_zone"),
    aimagName: text("aimag_name"),
    stockDeductedAt: timestamp("stock_deducted_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    legacyId: integer("legacy_id").unique(),
    legacyNumber: text("legacy_number").unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("orders_status_created_idx").on(table.status, table.createdAt),
    index("orders_customer_idx").on(table.customerId),
    check(
      "orders_delivery_zone_check",
      sql`${table.deliveryZone} IS NULL OR ${table.deliveryZone} IN ('green', 'yellow', 'red', 'aimag')`,
    ),
  ],
);

/** The price is frozen when the order is placed. `unit_cost` is set when stock moves. */
export const orderLines = shop.table(
  "order_lines",
  {
    orderId: uuid("order_id")
      .$type<OrderId>()
      .notNull()
      .references(() => orders.id),
    productId: uuid("product_id")
      .$type<ProductId>()
      .notNull()
      .references(() => products.id),
    quantity: integer("quantity").notNull(),
    unitPrice: integer("unit_price").notNull(),
    unitCost: integer("unit_cost"),
  },
  (table) => [
    primaryKey({ columns: [table.orderId, table.productId] }),
    index("order_lines_product_idx").on(table.productId),
    check("order_lines_quantity_check", sql`${table.quantity} > 0`),
    check("order_lines_unit_price_check", sql`${table.unitPrice} >= 0`),
  ],
);

/** A negative amount is a refund. `provider_ref` makes a QPay or Khaan transaction count once. */
export const payments = shop.table(
  "payments",
  {
    id: uuid("id").$type<PaymentId>().primaryKey(),
    orderId: uuid("order_id")
      .$type<OrderId>()
      .notNull()
      .references(() => orders.id),
    amount: integer("amount").notNull(),
    method: paymentMethod("method").notNull(),
    providerRef: text("provider_ref").unique(),
    actor: text("actor").notNull(),
    legacyId: integer("legacy_id").unique(),
    legacyNumber: text("legacy_number").unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("payments_order_idx").on(table.orderId),
    check("payments_amount_check", sql`${table.amount} <> 0`),
  ],
);

/** The order timeline and the [undo] trail. Rows are only ever inserted. */
export const orderEvents = shop.table(
  "order_events",
  {
    id: uuid("id").$type<OrderEventId>().primaryKey(),
    orderId: uuid("order_id")
      .$type<OrderId>()
      .notNull()
      .references(() => orders.id),
    type: orderEventType("type").notNull(),
    actor: text("actor").notNull(),
    data: jsonb("data").$type<OrderEventData>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("order_events_order_idx").on(table.orderId, table.createdAt)],
);

/**
 * better-auth's four tables, for dashboard sign-in. better-auth writes every
 * row and its timestamps; apps/api/src/auth.ts gives it UUIDv4 ids. Nothing
 * outside that file reads them.
 */
export const users = shop.table("users", {
  id: uuid("id").$type<UserId>().primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull(),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});

export const sessions = shop.table(
  "sessions",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .$type<UserId>()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("sessions_user_idx").on(table.userId)],
);

export const accounts = shop.table(
  "accounts",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .$type<UserId>()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("accounts_user_idx").on(table.userId)],
);

export const verifications = shop.table(
  "verifications",
  {
    id: uuid("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("verifications_identifier_idx").on(table.identifier)],
);

/**
 * One row per change to `products.stock`, written in the same transaction.
 * `change` may be 0: a first count that finds nothing still turns null stock into 0.
 */
export const stockMoves = shop.table(
  "stock_moves",
  {
    id: uuid("id").$type<StockMoveId>().primaryKey(),
    productId: uuid("product_id")
      .$type<ProductId>()
      .notNull()
      .references(() => products.id),
    change: integer("change").notNull(),
    reason: stockMoveReason("reason").notNull(),
    orderId: uuid("order_id")
      .$type<OrderId>()
      .references(() => orders.id),
    note: text("note"),
    actor: text("actor").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("stock_moves_product_idx").on(table.productId, table.createdAt)],
);

/** A QPay invoice made for an order's balance. The callback and the sweep re-check these. */
export const qpayInvoices = shop.table(
  "qpay_invoices",
  {
    id: text("id").$type<QPayInvoiceId>().primaryKey(),
    orderId: uuid("order_id")
      .$type<OrderId>()
      .notNull()
      .references(() => orders.id),
    amount: integer("amount").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("qpay_invoices_order_idx").on(table.orderId)],
);

/**
 * An incoming Khaan transfer, counted once by its fingerprint. `payment_id`
 * is null while it sits in the unmatched inbox.
 */
export const bankTransactions = shop.table(
  "bank_transactions",
  {
    id: uuid("id").$type<BankTransactionId>().primaryKey(),
    fingerprint: text("fingerprint").notNull().unique(),
    amount: integer("amount").notNull(),
    description: text("description").notNull(),
    account: text("account"),
    happenedAt: timestamp("happened_at", { withTimezone: true }).notNull(),
    paymentId: uuid("payment_id")
      .$type<PaymentId>()
      .unique()
      .references(() => payments.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("bank_transactions_unmatched_idx")
      .on(table.happenedAt)
      .where(sql`payment_id is null`),
  ],
);

/**
 * What we bought from a supplier. Amazon's order number makes a re-import a
 * no-op. Batches are clusters of `ordered_on` and never stored.
 */
export const supplierOrders = shop.table(
  "supplier_orders",
  {
    id: uuid("id").$type<SupplierOrderId>().primaryKey(),
    number: text("number").$type<AmazonOrderNumber>().notNull().unique(),
    supplier: text("supplier").notNull().default("amazon"),
    orderedOn: date("ordered_on", { mode: "string" }).notNull(),
    totalCents: integer("total_cents"),
    fxRate: integer("fx_rate"),
    shippingUsdCents: integer("shipping_usd_cents"),
  },
  (table) => [
    index("supplier_orders_ordered_on_idx").on(table.orderedOn),
    check("supplier_orders_fx_rate_check", sql`${table.fxRate} IS NULL OR ${table.fxRate} > 0`),
    check(
      "supplier_orders_shipping_usd_cents_check",
      sql`${table.shippingUsdCents} IS NULL OR ${table.shippingUsdCents} >= 0`,
    ),
  ],
);

/**
 * One product on a supplier order. `received` fills as boxes arrive; a set
 * `closed_at` means the rest is not coming. `unit_cost_cents` is known only for
 * a one-product order with a total. `product_id` is null until the shop has the ASIN.
 */
export const supplierOrderLines = shop.table(
  "supplier_order_lines",
  {
    orderId: uuid("order_id")
      .$type<SupplierOrderId>()
      .notNull()
      .references(() => supplierOrders.id),
    asin: text("asin").notNull(),
    title: text("title").notNull(),
    qty: integer("qty").notNull(),
    unitCostCents: integer("unit_cost_cents"),
    productId: uuid("product_id")
      .$type<ProductId>()
      .references(() => products.id),
    received: integer("received").notNull().default(0),
    expiryDate: date("expiry_date", { mode: "string" }),
    quarantinedQty: integer("quarantined_qty").notNull().default(0),
    landedCostTugrik: integer("landed_cost_tugrik"),
    closedAt: timestamp("closed_at", { withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.orderId, table.asin] }),
    index("supplier_order_lines_product_idx").on(table.productId),
    index("supplier_order_lines_asin_idx").on(table.asin),
    check("supplier_order_lines_qty_check", sql`${table.qty} > 0`),
    check("supplier_order_lines_received_check", sql`${table.received} between 0 and ${table.qty}`),
    check("supplier_order_lines_quarantined_qty_check", sql`${table.quarantinedQty} >= 0`),
    check(
      "supplier_order_lines_landed_cost_tugrik_check",
      sql`${table.landedCostTugrik} IS NULL OR ${table.landedCostTugrik} > 0`,
    ),
  ],
);

/**
 * Telegram / async event outbox, written in the same transaction as the change
 * it reports. The dispatcher claims a row until `claimed_until`, sends it, and
 * sets `sent_at`.
 */
export const outbox = shop.table(
  "outbox",
  {
    id: uuid("id").$type<OutboxId>().primaryKey(),
    kind: outboxKind("kind").notNull(),
    text: text("text").notNull(),
    idempotencyKey: text("idempotency_key").unique(),
    payload: jsonb("payload"),
    attempts: integer("attempts").notNull().default(0),
    claimedUntil: timestamp("claimed_until", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("outbox_pending_idx")
      .on(table.createdAt)
      .where(sql`sent_at is null`),
  ],
);
