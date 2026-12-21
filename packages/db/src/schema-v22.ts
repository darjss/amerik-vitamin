import type {
  AdSpendDailyId,
  BundleId,
  CustomerId,
  DeliveryDispatchId,
  KhanBankCreditId,
  LegacyOrderLineId,
  MessengerIdentityId,
  OrderId,
  PaymentId,
  PaymentLinkId,
  ProductId,
  RestockWaitlistId,
} from "@amerik/contracts";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { customers, deliveryProvider, orders, payments, products, shop } from "./schema.ts";

/**
 * Additive Schema v2.2 tables on `shop.*` (PR-03). Re-exported from
 * `schema.ts` so Drizzle and callers see one unified schema module.
 */

/**
 * Incoming Khan Bank SMS credits forwarded from the dedicated iPhone Shortcut
 * (Scar #1). Deduplicated by `sha256`. `payment_id` is null until matched.
 */
export const khanBankCredits = shop.table(
  "khan_bank_credits",
  {
    id: uuid("id").$type<KhanBankCreditId>().primaryKey(),
    sha256: text("sha256").notNull().unique(),
    account: text("account").notNull(),
    amount: integer("amount").notNull(),
    senderName: text("sender_name"),
    description: text("description").notNull(),
    rawSms: text("raw_sms").notNull(),
    happenedAt: timestamp("happened_at", { withTimezone: true }).notNull(),
    paymentId: uuid("payment_id")
      .$type<PaymentId>()
      .unique()
      .references(() => payments.id),
    matchedOrderId: uuid("matched_order_id")
      .$type<OrderId>()
      .references(() => orders.id),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    check("khan_bank_credits_amount_check", sql`${table.amount} > 0`),
    index("khan_bank_credits_unmatched_idx")
      .on(table.happenedAt)
      .where(sql`payment_id IS NULL`),
  ],
);

/** Heartbeats for external devices such as the SMS-forwarding iPhone (Decision #3). */
export const deviceHeartbeats = shop.table("device_heartbeats", {
  deviceKey: text("device_key").primaryKey(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull(),
  lastAlertAt: timestamp("last_alert_at", { withTimezone: true }),
  meta: jsonb("meta"),
});

/**
 * Outbound courier/TU dispatches (Scar #5). TU Delivery drivers never collect
 * cash, enforced at the database layer via CHECK constraint.
 */
export const deliveryDispatches = shop.table(
  "delivery_dispatches",
  {
    id: uuid("id").$type<DeliveryDispatchId>().primaryKey(),
    orderId: uuid("order_id")
      .$type<OrderId>()
      .notNull()
      .references(() => orders.id),
    provider: deliveryProvider("provider").notNull(),
    fingerprint: text("fingerprint").notNull(),
    externalId: text("external_id"),
    zone: text("zone"),
    getMoney: integer("get_money").notNull().default(0),
    status: text("status").notNull(),
    payload: jsonb("payload"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  },
  (table) => [
    unique("delivery_dispatches_order_fingerprint_key").on(table.orderId, table.fingerprint),
    index("delivery_dispatches_order_idx").on(table.orderId),
    check(
      "delivery_dispatches_get_money_check",
      sql`${table.getMoney} >= 0 AND (${table.provider} <> 'tu_delivery' OR ${table.getMoney} = 0)`,
    ),
  ],
);

/** Short shareable payment links for `/pay/:code` (Decision #6, Scar #2). */
export const paymentLinks = shop.table(
  "payment_links",
  {
    id: uuid("id").$type<PaymentLinkId>().primaryKey(),
    orderId: uuid("order_id")
      .$type<OrderId>()
      .notNull()
      .references(() => orders.id),
    code: text("code").notNull().unique(),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("payment_links_order_idx").on(table.orderId)],
);

/** Persistent packing checkmarks (Scar #4: never in localStorage). */
export const packingTicks = shop.table(
  "packing_ticks",
  {
    orderId: uuid("order_id")
      .$type<OrderId>()
      .notNull()
      .references(() => orders.id),
    productId: uuid("product_id")
      .$type<ProductId>()
      .notNull()
      .references(() => products.id),
    pickedQty: integer("picked_qty").notNull().default(0),
    bagged: boolean("bagged").notNull().default(false),
    shortageFlaggedAt: timestamp("shortage_flagged_at", { withTimezone: true }),
    shortageQty: integer("shortage_qty"),
    actor: text("actor").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.orderId, table.productId] }),
    index("packing_ticks_product_idx").on(table.productId),
    check("packing_ticks_picked_qty_check", sql`${table.pickedQty} >= 0`),
    check(
      "packing_ticks_shortage_qty_check",
      sql`${table.shortageQty} IS NULL OR ${table.shortageQty} > 0`,
    ),
  ],
);

/** Product bundles for tiered discounts (Decision #15). */
export const bundles = shop.table(
  "bundles",
  {
    id: uuid("id").$type<BundleId>().primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    nameMn: text("name_mn").notNull(),
    discountPct: integer("discount_pct").notNull(),
    minQty: integer("min_qty").notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    check(
      "bundles_discount_pct_check",
      sql`${table.discountPct} > 0 AND ${table.discountPct} < 100`,
    ),
    check("bundles_min_qty_check", sql`${table.minQty} > 0`),
  ],
);

export const bundleItems = shop.table(
  "bundle_items",
  {
    bundleId: uuid("bundle_id")
      .$type<BundleId>()
      .notNull()
      .references(() => bundles.id),
    productId: uuid("product_id")
      .$type<ProductId>()
      .notNull()
      .references(() => products.id),
    quantity: integer("quantity").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.bundleId, table.productId] }),
    index("bundle_items_product_idx").on(table.productId),
    check("bundle_items_quantity_check", sql`${table.quantity} > 0`),
  ],
);

/** Customer restock notifications via WeSend SMS or Messenger (Decision #4). */
export const restockWaitlists = shop.table(
  "restock_waitlists",
  {
    id: uuid("id").$type<RestockWaitlistId>().primaryKey(),
    productId: uuid("product_id")
      .$type<ProductId>()
      .notNull()
      .references(() => products.id),
    channel: text("channel").notNull(),
    contact: text("contact").notNull(),
    customerId: uuid("customer_id")
      .$type<CustomerId>()
      .references(() => customers.id),
    notifiedRestockKey: text("notified_restock_key"),
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    check("restock_waitlists_channel_check", sql`${table.channel} IN ('wesend_sms', 'messenger')`),
    index("restock_waitlists_product_idx").on(table.productId),
    uniqueIndex("restock_waitlists_active_unique_idx")
      .on(table.productId, table.channel, table.contact)
      .where(sql`notified_at IS NULL`),
  ],
);

/**
 * Raw imported line items from vit-store (Scar #7). `product_id` stays null
 * when a legacy slug cannot be resolved automatically.
 */
export const legacyOrderLines = shop.table(
  "legacy_order_lines",
  {
    id: uuid("id").$type<LegacyOrderLineId>().primaryKey(),
    legacyOrderNumber: text("legacy_order_number").notNull(),
    orderId: uuid("order_id")
      .$type<OrderId>()
      .references(() => orders.id),
    legacySlug: text("legacy_slug").notNull(),
    productId: uuid("product_id")
      .$type<ProductId>()
      .references(() => products.id),
    quantity: integer("quantity").notNull(),
    unitPrice: integer("unit_price").notNull(),
    unitCost: integer("unit_cost"),
    importedAt: timestamp("imported_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    unique("legacy_order_lines_order_slug_key").on(table.legacyOrderNumber, table.legacySlug),
    index("legacy_order_lines_order_idx").on(table.orderId),
    index("legacy_order_lines_product_idx").on(table.productId),
    check("legacy_order_lines_quantity_check", sql`${table.quantity} > 0`),
    check("legacy_order_lines_unit_price_check", sql`${table.unitPrice} >= 0`),
    check(
      "legacy_order_lines_unit_cost_check",
      sql`${table.unitCost} IS NULL OR ${table.unitCost} > 0`,
    ),
  ],
);

/** Daily ad spend snapshots synced from Meta / other platforms (Decision #18). */
export const adSpendDaily = shop.table(
  "ad_spend_daily",
  {
    id: uuid("id").$type<AdSpendDailyId>().primaryKey(),
    day: date("day", { mode: "string" }).notNull(),
    platform: text("platform").notNull(),
    campaignId: text("campaign_id").notNull(),
    campaignName: text("campaign_name").notNull(),
    spendUsdCents: integer("spend_usd_cents").notNull(),
    spendTugrik: integer("spend_tugrik").notNull(),
    impressions: integer("impressions").notNull().default(0),
    clicks: integer("clicks").notNull().default(0),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    unique("ad_spend_daily_day_platform_campaign_key").on(
      table.day,
      table.platform,
      table.campaignId,
    ),
    check("ad_spend_daily_spend_usd_cents_check", sql`${table.spendUsdCents} >= 0`),
    check("ad_spend_daily_spend_tugrik_check", sql`${table.spendTugrik} >= 0`),
  ],
);

/** Maps a Messenger `(page_id, psid)` pair to a `shop.customers` row. */
export const messengerIdentities = shop.table(
  "messenger_identities",
  {
    id: uuid("id").$type<MessengerIdentityId>().primaryKey(),
    customerId: uuid("customer_id")
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id),
    pageId: text("page_id").notNull(),
    psid: text("psid").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    unique("messenger_identities_page_psid_key").on(table.pageId, table.psid),
    index("messenger_identities_customer_idx").on(table.customerId),
  ],
);
