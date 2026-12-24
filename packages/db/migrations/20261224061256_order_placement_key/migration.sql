ALTER TABLE "shop"."orders" ADD COLUMN "placement_key" text;--> statement-breakpoint
ALTER TABLE "shop"."orders" ADD CONSTRAINT "orders_placement_key_key" UNIQUE("placement_key");