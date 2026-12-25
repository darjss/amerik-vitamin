import { ChatSender, ChatSendStatus } from "@amerik/contracts";
import type {
  ChatAttachment,
  ChatId,
  ChatMessageId,
  ChatOperationId,
  MessengerEventId,
} from "@amerik/contracts";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  check,
  index,
  jsonb,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { chats, shop } from "./schema-base.ts";

export const chatSender = shop.enum("chat_sender", ChatSender.literals);

export const chatSendStatus = shop.enum("chat_send_status", ChatSendStatus.literals);

export const chatMessages = shop.table(
  "chat_messages",
  {
    id: uuid("id").$type<ChatMessageId>().primaryKey(),
    chatId: uuid("chat_id")
      .$type<ChatId>()
      .notNull()
      .references(() => chats.id),
    sender: chatSender("sender").notNull(),
    eventId: text("event_id").$type<MessengerEventId>(),
    operationId: text("operation_id").$type<ChatOperationId>(),
    sendStatus: chatSendStatus("send_status"),
    answersId: uuid("answers_id")
      .$type<ChatMessageId>()
      .references((): AnyPgColumn => chatMessages.id),
    text: text("text"),
    attachments: jsonb("attachments").$type<ReadonlyArray<ChatAttachment>>().notNull(),
    writtenAt: timestamp("written_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    unique("chat_messages_chat_event_key").on(table.chatId, table.eventId),
    unique("chat_messages_chat_operation_key").on(table.chatId, table.operationId),
    index("chat_messages_chat_written_idx").on(table.chatId, table.writtenAt, table.id),
    index("chat_messages_customer_written_idx")
      .on(table.writtenAt)
      .where(sql`sender = 'customer'`),
    check(
      "chat_messages_send_check",
      sql`(${table.operationId} IS NULL) = (${table.sendStatus} IS NULL) AND (${table.operationId} IS NULL OR ${table.sender} = 'bot')`,
    ),
    check(
      "chat_messages_known_check",
      sql`${table.eventId} IS NOT NULL OR ${table.operationId} IS NOT NULL`,
    ),
  ],
);
