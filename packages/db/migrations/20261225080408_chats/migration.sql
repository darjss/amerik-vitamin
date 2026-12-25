CREATE TYPE "shop"."chat_send_status" AS ENUM('reserved', 'sent', 'uncertain');--> statement-breakpoint
CREATE TYPE "shop"."chat_sender" AS ENUM('customer', 'bot', 'mom');--> statement-breakpoint
CREATE TABLE "shop"."chats" (
	"id" uuid PRIMARY KEY,
	"page_id" text NOT NULL,
	"psid" text NOT NULL,
	"basket" jsonb DEFAULT '[]' NOT NULL,
	"phone" text,
	"address" text,
	"quoted_total" integer,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "chats_page_psid_key" UNIQUE("page_id","psid"),
	CONSTRAINT "chats_phone_check" CHECK ("phone" ~ '^[0-9]{8}$'),
	CONSTRAINT "chats_quoted_total_check" CHECK ("quoted_total" >= 0)
);
--> statement-breakpoint
CREATE TABLE "shop"."chat_messages" (
	"id" uuid PRIMARY KEY,
	"chat_id" uuid NOT NULL,
	"sender" "shop"."chat_sender" NOT NULL,
	"event_id" text,
	"operation_id" text,
	"send_status" "shop"."chat_send_status",
	"answers_id" uuid,
	"text" text,
	"attachments" jsonb NOT NULL,
	"written_at" timestamp with time zone NOT NULL,
	CONSTRAINT "chat_messages_chat_event_key" UNIQUE("chat_id","event_id"),
	CONSTRAINT "chat_messages_chat_operation_key" UNIQUE("chat_id","operation_id"),
	CONSTRAINT "chat_messages_send_check" CHECK (("operation_id" IS NULL) = ("send_status" IS NULL) AND ("operation_id" IS NULL OR "sender" = 'bot')),
	CONSTRAINT "chat_messages_known_check" CHECK ("event_id" IS NOT NULL OR "operation_id" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "shop"."orders" ADD COLUMN "chat_id" uuid;--> statement-breakpoint
ALTER TABLE "shop"."store_config" ADD COLUMN "chat_delivery_fee" integer DEFAULT 5000 NOT NULL;--> statement-breakpoint
CREATE INDEX "orders_chat_idx" ON "shop"."orders" ("chat_id");--> statement-breakpoint
CREATE INDEX "chat_messages_chat_written_idx" ON "shop"."chat_messages" ("chat_id","written_at","id");--> statement-breakpoint
CREATE INDEX "chat_messages_customer_written_idx" ON "shop"."chat_messages" ("written_at") WHERE sender = 'customer';--> statement-breakpoint
ALTER TABLE "shop"."orders" ADD CONSTRAINT "orders_chat_id_chats_id_fkey" FOREIGN KEY ("chat_id") REFERENCES "shop"."chats"("id");--> statement-breakpoint
ALTER TABLE "shop"."chat_messages" ADD CONSTRAINT "chat_messages_chat_id_chats_id_fkey" FOREIGN KEY ("chat_id") REFERENCES "shop"."chats"("id");--> statement-breakpoint
ALTER TABLE "shop"."chat_messages" ADD CONSTRAINT "chat_messages_answers_id_chat_messages_id_fkey" FOREIGN KEY ("answers_id") REFERENCES "shop"."chat_messages"("id");--> statement-breakpoint
ALTER TABLE "shop"."store_config" ADD CONSTRAINT "store_config_chat_delivery_fee_check" CHECK ("chat_delivery_fee" >= 0);