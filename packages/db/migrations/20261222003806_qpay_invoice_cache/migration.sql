ALTER TABLE "shop"."qpay_invoices" ADD COLUMN "qr_text" text;--> statement-breakpoint
ALTER TABLE "shop"."qpay_invoices" ADD COLUMN "qr_image" text;--> statement-breakpoint
ALTER TABLE "shop"."qpay_invoices" ADD COLUMN "short_url" text;--> statement-breakpoint
ALTER TABLE "shop"."qpay_invoices" ADD COLUMN "urls" jsonb;