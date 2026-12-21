CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE TYPE "shop"."delivery_provider" AS ENUM('tu_delivery', 'local_courier', 'pickup');--> statement-breakpoint
ALTER TYPE "shop"."order_status" ADD VALUE IF NOT EXISTS 'ready_to_pack' AFTER 'paid';--> statement-breakpoint
ALTER TYPE "shop"."outbox_kind" ADD VALUE IF NOT EXISTS 'capi_purchase';--> statement-breakpoint
ALTER TYPE "shop"."outbox_kind" ADD VALUE IF NOT EXISTS 'wesend_sms';--> statement-breakpoint
ALTER TYPE "shop"."outbox_kind" ADD VALUE IF NOT EXISTS 'restock_waitlist';--> statement-breakpoint
ALTER TYPE "shop"."outbox_kind" ADD VALUE IF NOT EXISTS 'packing_shortage';--> statement-breakpoint
ALTER TYPE "shop"."outbox_kind" ADD VALUE IF NOT EXISTS 'iphone_heartbeat_alert';--> statement-breakpoint
ALTER TYPE "shop"."outbox_kind" ADD VALUE IF NOT EXISTS 'daily_digest';--> statement-breakpoint
ALTER TYPE "shop"."outbox_kind" ADD VALUE IF NOT EXISTS 'bot_handoff';--> statement-breakpoint
ALTER TYPE "shop"."outbox_kind" ADD VALUE IF NOT EXISTS 'messenger_order_created';--> statement-breakpoint
ALTER TYPE "shop"."outbox_kind" ADD VALUE IF NOT EXISTS 'order_dispatched';--> statement-breakpoint
ALTER TYPE "shop"."outbox_kind" ADD VALUE IF NOT EXISTS 'abandoned_pay_reminder';--> statement-breakpoint
CREATE TABLE "shop"."ad_spend_daily" (
	"id" uuid PRIMARY KEY,
	"day" date NOT NULL,
	"platform" text NOT NULL,
	"campaign_id" text NOT NULL,
	"campaign_name" text NOT NULL,
	"spend_usd_cents" integer NOT NULL,
	"spend_tugrik" integer NOT NULL,
	"impressions" integer DEFAULT 0 NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL,
	"synced_at" timestamp with time zone NOT NULL,
	CONSTRAINT "ad_spend_daily_day_platform_campaign_key" UNIQUE("day","platform","campaign_id"),
	CONSTRAINT "ad_spend_daily_spend_usd_cents_check" CHECK ("spend_usd_cents" >= 0),
	CONSTRAINT "ad_spend_daily_spend_tugrik_check" CHECK ("spend_tugrik" >= 0)
);
--> statement-breakpoint
CREATE TABLE "shop"."bundle_items" (
	"bundle_id" uuid,
	"product_id" uuid,
	"quantity" integer NOT NULL,
	CONSTRAINT "bundle_items_pkey" PRIMARY KEY("bundle_id","product_id"),
	CONSTRAINT "bundle_items_quantity_check" CHECK ("quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "shop"."bundles" (
	"id" uuid PRIMARY KEY,
	"slug" text NOT NULL UNIQUE,
	"name" text NOT NULL,
	"name_mn" text NOT NULL,
	"discount_pct" integer NOT NULL,
	"min_qty" integer NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "bundles_discount_pct_check" CHECK ("discount_pct" > 0 AND "discount_pct" < 100),
	CONSTRAINT "bundles_min_qty_check" CHECK ("min_qty" > 0)
);
--> statement-breakpoint
CREATE TABLE "shop"."delivery_dispatches" (
	"id" uuid PRIMARY KEY,
	"order_id" uuid NOT NULL,
	"provider" "shop"."delivery_provider" NOT NULL,
	"fingerprint" text NOT NULL,
	"external_id" text,
	"zone" text,
	"get_money" integer DEFAULT 0 NOT NULL,
	"status" text NOT NULL,
	"payload" jsonb,
	"created_at" timestamp with time zone NOT NULL,
	"dispatched_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	CONSTRAINT "delivery_dispatches_order_fingerprint_key" UNIQUE("order_id","fingerprint"),
	CONSTRAINT "delivery_dispatches_get_money_check" CHECK ("get_money" >= 0 AND ("provider" <> 'tu_delivery' OR "get_money" = 0))
);
--> statement-breakpoint
CREATE TABLE "shop"."device_heartbeats" (
	"device_key" text PRIMARY KEY,
	"last_seen_at" timestamp with time zone NOT NULL,
	"last_alert_at" timestamp with time zone,
	"meta" jsonb
);
--> statement-breakpoint
CREATE TABLE "shop"."khan_bank_credits" (
	"id" uuid PRIMARY KEY,
	"sha256" text NOT NULL UNIQUE,
	"account" text NOT NULL,
	"amount" integer NOT NULL,
	"sender_name" text,
	"description" text NOT NULL,
	"raw_sms" text NOT NULL,
	"happened_at" timestamp with time zone NOT NULL,
	"payment_id" uuid UNIQUE,
	"matched_order_id" uuid,
	"received_at" timestamp with time zone NOT NULL,
	CONSTRAINT "khan_bank_credits_amount_check" CHECK ("amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "shop"."legacy_order_lines" (
	"id" uuid PRIMARY KEY,
	"legacy_order_number" text NOT NULL,
	"order_id" uuid,
	"legacy_slug" text NOT NULL,
	"product_id" uuid,
	"quantity" integer NOT NULL,
	"unit_price" integer NOT NULL,
	"unit_cost" integer,
	"imported_at" timestamp with time zone NOT NULL,
	CONSTRAINT "legacy_order_lines_order_slug_key" UNIQUE("legacy_order_number","legacy_slug"),
	CONSTRAINT "legacy_order_lines_quantity_check" CHECK ("quantity" > 0),
	CONSTRAINT "legacy_order_lines_unit_price_check" CHECK ("unit_price" >= 0),
	CONSTRAINT "legacy_order_lines_unit_cost_check" CHECK ("unit_cost" IS NULL OR "unit_cost" > 0)
);
--> statement-breakpoint
CREATE TABLE "shop"."messenger_identities" (
	"id" uuid PRIMARY KEY,
	"customer_id" uuid NOT NULL,
	"page_id" text NOT NULL,
	"psid" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "messenger_identities_page_psid_key" UNIQUE("page_id","psid")
);
--> statement-breakpoint
CREATE TABLE "shop"."packing_ticks" (
	"order_id" uuid,
	"product_id" uuid,
	"picked_qty" integer DEFAULT 0 NOT NULL,
	"bagged" boolean DEFAULT false NOT NULL,
	"shortage_flagged_at" timestamp with time zone,
	"shortage_qty" integer,
	"actor" text NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "packing_ticks_pkey" PRIMARY KEY("order_id","product_id"),
	CONSTRAINT "packing_ticks_picked_qty_check" CHECK ("picked_qty" >= 0),
	CONSTRAINT "packing_ticks_shortage_qty_check" CHECK ("shortage_qty" IS NULL OR "shortage_qty" > 0)
);
--> statement-breakpoint
CREATE TABLE "shop"."payment_links" (
	"id" uuid PRIMARY KEY,
	"order_id" uuid NOT NULL,
	"code" text NOT NULL UNIQUE,
	"token_hash" text NOT NULL UNIQUE,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shop"."product_twins" (
	"product_id" uuid,
	"twin_product_id" uuid,
	"priority" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "product_twins_pkey" PRIMARY KEY("product_id","twin_product_id"),
	CONSTRAINT "product_twins_distinct_check" CHECK ("product_id" <> "twin_product_id")
);
--> statement-breakpoint
CREATE TABLE "shop"."restock_waitlists" (
	"id" uuid PRIMARY KEY,
	"product_id" uuid NOT NULL,
	"channel" text NOT NULL,
	"contact" text NOT NULL,
	"customer_id" uuid,
	"notified_restock_key" text,
	"notified_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "restock_waitlists_channel_check" CHECK ("channel" IN ('wesend_sms', 'messenger'))
);
--> statement-breakpoint
CREATE TABLE "shop"."store_config" (
	"id" integer PRIMARY KEY DEFAULT 1,
	"delivery_fee" integer NOT NULL,
	"cutoff_hour_ub" integer NOT NULL,
	"cutoff_minute_ub" integer NOT NULL,
	"khan_account" text NOT NULL,
	"khan_account_full" text,
	"khan_account_name" text,
	"bundle_2_discount_pct" integer DEFAULT 8 NOT NULL,
	"bundle_3_discount_pct" integer DEFAULT 12 NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "store_config_singleton_check" CHECK ("id" = 1),
	CONSTRAINT "store_config_delivery_fee_check" CHECK ("delivery_fee" >= 0),
	CONSTRAINT "store_config_cutoff_hour_ub_check" CHECK ("cutoff_hour_ub" BETWEEN 0 AND 23),
	CONSTRAINT "store_config_cutoff_minute_ub_check" CHECK ("cutoff_minute_ub" BETWEEN 0 AND 59)
);
--> statement-breakpoint
ALTER TABLE "shop"."orders" ADD COLUMN "delivery_zone" text;--> statement-breakpoint
ALTER TABLE "shop"."orders" ADD COLUMN "aimag_name" text;--> statement-breakpoint
ALTER TABLE "shop"."orders" ADD COLUMN "stock_deducted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shop"."orders" ADD COLUMN "cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shop"."orders" ADD COLUMN "legacy_number" text;--> statement-breakpoint
ALTER TABLE "shop"."outbox" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
ALTER TABLE "shop"."outbox" ADD COLUMN "payload" jsonb;--> statement-breakpoint
ALTER TABLE "shop"."payments" ADD COLUMN "legacy_number" text;--> statement-breakpoint
ALTER TABLE "shop"."products" ADD COLUMN "weight_grams" integer;--> statement-breakpoint
ALTER TABLE "shop"."products" ADD COLUMN "active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "shop"."supplier_order_lines" ADD COLUMN "expiry_date" date;--> statement-breakpoint
ALTER TABLE "shop"."supplier_order_lines" ADD COLUMN "quarantined_qty" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "shop"."supplier_order_lines" ADD COLUMN "landed_cost_tugrik" integer;--> statement-breakpoint
ALTER TABLE "shop"."supplier_orders" ADD COLUMN "supplier" text DEFAULT 'amazon' NOT NULL;--> statement-breakpoint
ALTER TABLE "shop"."supplier_orders" ADD COLUMN "fx_rate" integer;--> statement-breakpoint
ALTER TABLE "shop"."supplier_orders" ADD COLUMN "shipping_usd_cents" integer;--> statement-breakpoint
ALTER TABLE "shop"."orders" ADD CONSTRAINT "orders_legacy_number_key" UNIQUE("legacy_number");--> statement-breakpoint
ALTER TABLE "shop"."outbox" ADD CONSTRAINT "outbox_idempotency_key_key" UNIQUE("idempotency_key");--> statement-breakpoint
ALTER TABLE "shop"."payments" ADD CONSTRAINT "payments_legacy_number_key" UNIQUE("legacy_number");--> statement-breakpoint
CREATE INDEX "bundle_items_product_idx" ON "shop"."bundle_items" ("product_id");--> statement-breakpoint
CREATE INDEX "delivery_dispatches_order_idx" ON "shop"."delivery_dispatches" ("order_id");--> statement-breakpoint
CREATE INDEX "khan_bank_credits_unmatched_idx" ON "shop"."khan_bank_credits" ("happened_at") WHERE payment_id IS NULL;--> statement-breakpoint
CREATE INDEX "legacy_order_lines_order_idx" ON "shop"."legacy_order_lines" ("order_id");--> statement-breakpoint
CREATE INDEX "legacy_order_lines_product_idx" ON "shop"."legacy_order_lines" ("product_id");--> statement-breakpoint
CREATE INDEX "messenger_identities_customer_idx" ON "shop"."messenger_identities" ("customer_id");--> statement-breakpoint
CREATE INDEX "packing_ticks_product_idx" ON "shop"."packing_ticks" ("product_id");--> statement-breakpoint
CREATE INDEX "payment_links_order_idx" ON "shop"."payment_links" ("order_id");--> statement-breakpoint
CREATE INDEX "product_twins_twin_idx" ON "shop"."product_twins" ("twin_product_id");--> statement-breakpoint
CREATE INDEX "products_name_trgm_idx" ON "shop"."products" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "products_name_mn_trgm_idx" ON "shop"."products" USING gin ("name_mn" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "products_line_trgm_idx" ON "shop"."products" USING gin ("line" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "restock_waitlists_product_idx" ON "shop"."restock_waitlists" ("product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "restock_waitlists_active_unique_idx" ON "shop"."restock_waitlists" ("product_id","channel","contact") WHERE notified_at IS NULL;--> statement-breakpoint
ALTER TABLE "shop"."bundle_items" ADD CONSTRAINT "bundle_items_bundle_id_bundles_id_fkey" FOREIGN KEY ("bundle_id") REFERENCES "shop"."bundles"("id");--> statement-breakpoint
ALTER TABLE "shop"."bundle_items" ADD CONSTRAINT "bundle_items_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "shop"."products"("id");--> statement-breakpoint
ALTER TABLE "shop"."delivery_dispatches" ADD CONSTRAINT "delivery_dispatches_order_id_orders_id_fkey" FOREIGN KEY ("order_id") REFERENCES "shop"."orders"("id");--> statement-breakpoint
ALTER TABLE "shop"."khan_bank_credits" ADD CONSTRAINT "khan_bank_credits_payment_id_payments_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "shop"."payments"("id");--> statement-breakpoint
ALTER TABLE "shop"."khan_bank_credits" ADD CONSTRAINT "khan_bank_credits_matched_order_id_orders_id_fkey" FOREIGN KEY ("matched_order_id") REFERENCES "shop"."orders"("id");--> statement-breakpoint
ALTER TABLE "shop"."legacy_order_lines" ADD CONSTRAINT "legacy_order_lines_order_id_orders_id_fkey" FOREIGN KEY ("order_id") REFERENCES "shop"."orders"("id");--> statement-breakpoint
ALTER TABLE "shop"."legacy_order_lines" ADD CONSTRAINT "legacy_order_lines_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "shop"."products"("id");--> statement-breakpoint
ALTER TABLE "shop"."messenger_identities" ADD CONSTRAINT "messenger_identities_customer_id_customers_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "shop"."customers"("id");--> statement-breakpoint
ALTER TABLE "shop"."packing_ticks" ADD CONSTRAINT "packing_ticks_order_id_orders_id_fkey" FOREIGN KEY ("order_id") REFERENCES "shop"."orders"("id");--> statement-breakpoint
ALTER TABLE "shop"."packing_ticks" ADD CONSTRAINT "packing_ticks_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "shop"."products"("id");--> statement-breakpoint
ALTER TABLE "shop"."payment_links" ADD CONSTRAINT "payment_links_order_id_orders_id_fkey" FOREIGN KEY ("order_id") REFERENCES "shop"."orders"("id");--> statement-breakpoint
ALTER TABLE "shop"."product_twins" ADD CONSTRAINT "product_twins_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "shop"."products"("id");--> statement-breakpoint
ALTER TABLE "shop"."product_twins" ADD CONSTRAINT "product_twins_twin_product_id_products_id_fkey" FOREIGN KEY ("twin_product_id") REFERENCES "shop"."products"("id");--> statement-breakpoint
ALTER TABLE "shop"."restock_waitlists" ADD CONSTRAINT "restock_waitlists_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "shop"."products"("id");--> statement-breakpoint
ALTER TABLE "shop"."restock_waitlists" ADD CONSTRAINT "restock_waitlists_customer_id_customers_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "shop"."customers"("id");--> statement-breakpoint
ALTER TABLE "shop"."orders" ADD CONSTRAINT "orders_delivery_zone_check" CHECK ("delivery_zone" IS NULL OR "delivery_zone" IN ('green', 'yellow', 'red', 'aimag'));--> statement-breakpoint
ALTER TABLE "shop"."products" ADD CONSTRAINT "products_weight_grams_check" CHECK ("weight_grams" IS NULL OR "weight_grams" > 0);--> statement-breakpoint
ALTER TABLE "shop"."supplier_order_lines" ADD CONSTRAINT "supplier_order_lines_quarantined_qty_check" CHECK ("quarantined_qty" >= 0);--> statement-breakpoint
ALTER TABLE "shop"."supplier_order_lines" ADD CONSTRAINT "supplier_order_lines_landed_cost_tugrik_check" CHECK ("landed_cost_tugrik" IS NULL OR "landed_cost_tugrik" > 0);--> statement-breakpoint
ALTER TABLE "shop"."supplier_orders" ADD CONSTRAINT "supplier_orders_fx_rate_check" CHECK ("fx_rate" IS NULL OR "fx_rate" > 0);--> statement-breakpoint
ALTER TABLE "shop"."supplier_orders" ADD CONSTRAINT "supplier_orders_shipping_usd_cents_check" CHECK ("shipping_usd_cents" IS NULL OR "shipping_usd_cents" >= 0);--> statement-breakpoint
INSERT INTO "shop"."store_config" (
	"id",
	"delivery_fee",
	"cutoff_hour_ub",
	"cutoff_minute_ub",
	"khan_account",
	"bundle_2_discount_pct",
	"bundle_3_discount_pct",
	"updated_at"
) VALUES (
	1,
	7000,
	13,
	0,
	'7435',
	8,
	12,
	now()
) ON CONFLICT ("id") DO NOTHING;