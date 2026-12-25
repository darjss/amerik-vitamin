import {
  ChatDriver,
  ChatId,
  ChatMessageId,
  ChatNotFound,
  ChatSendNotFound,
  ChatSendTaken,
  mentionsPhone,
  MomHasChat,
  newId,
  withoutAddressNote,
} from "@amerik/contracts";
import type {
  ChatAction,
  ListChatMessages,
  ListUnansweredMessages,
  MessengerEventId,
  RecordChatMessage,
  ReserveChatSend,
  SaveChatBasket,
  SettleChatSend,
  TellMom,
} from "@amerik/contracts";
import { nextStep } from "@amerik/core";
import { Database, dieOnDatabaseError, notify, schema, transaction } from "@amerik/db";
import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  ne,
  notExists,
  or,
} from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import * as Array from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import * as Option from "effect/Option";

import { isUnservedAddress } from "../providers/tu-delivery";
import { loadStoreConfig } from "./store";

const { chatMessages, chats } = schema;

export const lockChat = Effect.fn("chats.lockChat")(function* lockChat(chatId: ChatId) {
  const db = yield* Database;
  const [chat] = yield* db.select().from(chats).where(eq(chats.id, chatId)).for("update");

  return yield* Effect.fromNullishOr(chat).pipe(
    Effect.mapError(() => new ChatNotFound({ chatId })),
  );
});

const SALE_TALK = { minutes: 30 };

const isClosingSale = Effect.fn("chats.isClosingSale")(function* isClosingSale(
  chatId: ChatId,
  momWroteAt: Date,
) {
  const db = yield* Database;

  const recent = yield* db
    .select({
      sender: chatMessages.sender,
      text: chatMessages.text,
      writtenAt: chatMessages.writtenAt,
    })
    .from(chatMessages)
    .where(
      and(
        eq(chatMessages.chatId, chatId),
        gte(
          chatMessages.writtenAt,
          DateTime.toDateUtc(DateTime.subtract(DateTime.fromDateUnsafe(momWroteAt), SALE_TALK)),
        ),
      ),
    )
    .orderBy(asc(chatMessages.writtenAt), asc(chatMessages.id));

  return Array.takeWhile(
    recent,
    ({ sender, writtenAt }) => sender !== "bot" || writtenAt <= momWroteAt,
  ).some(({ sender, text }) => sender !== "bot" && mentionsPhone(text ?? ""));
});

export const chatDriver = Effect.fn("chats.chatDriver")(function* chatDriver(chatId: ChatId) {
  const db = yield* Database;

  const [last] = yield* db
    .select({ lastAt: chatMessages.writtenAt })
    .from(chatMessages)
    .where(and(eq(chatMessages.chatId, chatId), eq(chatMessages.sender, "mom")))
    .orderBy(desc(chatMessages.writtenAt))
    .limit(1);

  return last === undefined
    ? ChatDriver.cases.Bot.make({})
    : ChatDriver.cases.Mom.make({
        lastAt: last.lastAt,
        isClosingSale: yield* isClosingSale(chatId, last.lastAt),
      });
});

const openChat = Effect.fn("chats.openChat")(function* openChat({
  pageId,
  psid,
}: Pick<RecordChatMessage, "pageId" | "psid">) {
  const db = yield* Database;

  const [chat] = yield* db
    .insert(chats)
    .values({
      id: yield* newId(ChatId),
      pageId,
      psid,
      createdAt: DateTime.toDateUtc(yield* DateTime.now),
    })
    .onConflictDoUpdate({ target: [chats.pageId, chats.psid], set: { psid } })
    .returning({ id: chats.id });

  return (yield* Effect.fromNullishOr(chat).pipe(Effect.orDie)).id;
});

const findEvent = Effect.fn("chats.findEvent")(function* findEvent(
  chatId: ChatId,
  eventId: MessengerEventId,
) {
  const db = yield* Database;

  const [found] = yield* db
    .select({ id: chatMessages.id })
    .from(chatMessages)
    .where(and(eq(chatMessages.chatId, chatId), eq(chatMessages.eventId, eventId)));

  return yield* Effect.fromNullishOr(found).pipe(Effect.orDie);
});

export const recordChatMessage = Effect.fn("recordChatMessage")(function* recordChatMessage({
  pageId,
  psid,
  ...message
}: RecordChatMessage) {
  const db = yield* Database;
  const chatId = yield* openChat({ pageId, psid });

  const [inserted] = yield* db
    .insert(chatMessages)
    .values({ ...message, id: yield* newId(ChatMessageId), chatId })
    .onConflictDoNothing({ target: [chatMessages.chatId, chatMessages.eventId] })
    .returning({ id: chatMessages.id });

  const { id: messageId } = inserted ?? (yield* findEvent(chatId, message.eventId));
  const driver = yield* chatDriver(chatId);

  return {
    chatId,
    messageId,
    isNew: inserted !== undefined,
    next: nextStep(driver, yield* DateTime.now),
  };
}, transaction);

export const getChat = Effect.fn("getChat")(function* getChat({ chatId }: ChatAction) {
  const db = yield* Database;
  const [found] = yield* db.select().from(chats).where(eq(chats.id, chatId));

  const { id, pageId, psid, basket, phone, address, quotedTotal } = yield* Effect.fromNullishOr(
    found,
  ).pipe(Effect.mapError(() => new ChatNotFound({ chatId })));

  const driver = yield* chatDriver(chatId);
  const { chatDeliveryFee } = yield* loadStoreConfig();

  return {
    id,
    pageId,
    psid,
    driver,
    next: nextStep(driver, yield* DateTime.now),
    basket: { lines: basket, phone, address, quotedTotal },
    isAddressUnserved: isUnservedAddress(withoutAddressNote(address ?? "")),
    deliveryFee: chatDeliveryFee,
  };
}, dieOnDatabaseError);

const findSend = Effect.fn("chats.findSend")(function* findSend({
  chatId,
  operationId,
}: Pick<ReserveChatSend, "chatId" | "operationId">) {
  const db = yield* Database;

  const [send] = yield* db
    .select({ id: chatMessages.id, status: chatMessages.sendStatus })
    .from(chatMessages)
    .where(and(eq(chatMessages.chatId, chatId), eq(chatMessages.operationId, operationId)));

  return Option.fromNullishOr(send);
});

export const reserveChatSend = Effect.fn("reserveChatSend")(function* reserveChatSend(
  input: ReserveChatSend,
) {
  const { chatId, operationId } = input;
  const db = yield* Database;
  yield* lockChat(chatId);

  yield* Option.match(yield* findSend(input), {
    onNone: () => Effect.void,
    onSome: ({ status }) =>
      Effect.fail(new ChatSendTaken({ operationId, status: status ?? "uncertain" })),
  });

  const now = yield* DateTime.now;

  yield* Match.valueTags(nextStep(yield* chatDriver(chatId), now), {
    Answer: () => Effect.void,
    WakeAt: ({ at }) => Effect.fail(new MomHasChat({ chatId, until: at })),
  });

  const messageId = yield* newId(ChatMessageId);

  yield* db.insert(chatMessages).values({
    ...input,
    id: messageId,
    sender: "bot",
    sendStatus: "reserved",
    writtenAt: DateTime.toDateUtc(now),
  });

  return { messageId };
}, transaction);

const dropEarlyEcho = Effect.fn("chats.dropEarlyEcho")(function* dropEarlyEcho(
  chatId: ChatId,
  eventId: MessengerEventId,
) {
  const db = yield* Database;

  yield* db
    .delete(chatMessages)
    .where(
      and(
        eq(chatMessages.chatId, chatId),
        eq(chatMessages.eventId, eventId),
        ne(chatMessages.sender, "customer"),
        isNull(chatMessages.operationId),
      ),
    );
});

export const settleChatSend = Effect.fn("settleChatSend")(function* settleChatSend(
  input: SettleChatSend,
) {
  const { chatId, operationId, outcome } = input;
  const db = yield* Database;
  yield* lockChat(chatId);

  const send = yield* Effect.fromOption(
    yield* findSend(input),
    () => new ChatSendNotFound({ operationId }),
  );

  yield* Match.valueTags(outcome, {
    Sent: ({ eventId }) =>
      Effect.gen(function* markSent() {
        yield* eventId === null ? Effect.void : dropEarlyEcho(chatId, eventId);
        yield* db
          .update(chatMessages)
          .set({ sendStatus: "sent", eventId: eventId ?? undefined })
          .where(eq(chatMessages.id, send.id));
      }),
    Uncertain: () =>
      db
        .update(chatMessages)
        .set({ sendStatus: "uncertain" })
        .where(and(eq(chatMessages.id, send.id), eq(chatMessages.sendStatus, "reserved")))
        .pipe(Effect.asVoid),
  });
}, transaction);

export const listUnansweredMessages = Effect.fn("listUnansweredMessages")(
  function* listUnansweredMessages({ writtenAfter, writtenBefore, limit }: ListUnansweredMessages) {
    const db = yield* Database;
    const reply = alias(chatMessages, "reply");
    const answered = alias(chatMessages, "answered");

    const answersThisMessage = gte(answered.writtenAt, chatMessages.writtenAt);

    const repliesWhere = (condition: SQL | undefined) =>
      db
        .select({ id: reply.id })
        .from(reply)
        .leftJoin(
          answered,
          and(eq(answered.id, reply.answersId), eq(answered.chatId, reply.chatId)),
        )
        .where(and(eq(reply.chatId, chatMessages.chatId), condition));

    return yield* db
      .select({
        chatId: chatMessages.chatId,
        pageId: chats.pageId,
        psid: chats.psid,
        messageId: chatMessages.id,
        eventId: chatMessages.eventId,
        writtenAt: chatMessages.writtenAt,
        hasUnsettledSend: exists(
          repliesWhere(
            and(inArray(reply.sendStatus, ["reserved", "uncertain"]), answersThisMessage),
          ),
        ).mapWith(Boolean),
      })
      .from(chatMessages)
      .innerJoin(chats, eq(chats.id, chatMessages.chatId))
      .where(
        and(
          eq(chatMessages.sender, "customer"),
          gte(chatMessages.writtenAt, writtenAfter),
          lte(chatMessages.writtenAt, writtenBefore),
          notExists(
            repliesWhere(
              or(
                and(
                  ne(reply.sender, "customer"),
                  isNull(reply.sendStatus),
                  gt(reply.writtenAt, chatMessages.writtenAt),
                ),
                and(eq(reply.sendStatus, "sent"), answersThisMessage),
              ),
            ),
          ),
        ),
      )
      .orderBy(asc(chatMessages.writtenAt), asc(chatMessages.id))
      .limit(limit);
  },
  dieOnDatabaseError,
);

export const listChatMessages = Effect.fn("listChatMessages")(function* listChatMessages({
  chatId,
  before,
  limit,
}: ListChatMessages) {
  const db = yield* Database;

  const newestFirst = yield* db
    .select({
      id: chatMessages.id,
      sender: chatMessages.sender,
      eventId: chatMessages.eventId,
      operationId: chatMessages.operationId,
      sendStatus: chatMessages.sendStatus,
      text: chatMessages.text,
      attachments: chatMessages.attachments,
      writtenAt: chatMessages.writtenAt,
    })
    .from(chatMessages)
    .where(
      and(
        eq(chatMessages.chatId, chatId),
        before === undefined
          ? undefined
          : or(
              lt(chatMessages.writtenAt, before.writtenAt),
              and(eq(chatMessages.writtenAt, before.writtenAt), lt(chatMessages.id, before.id)),
            ),
      ),
    )
    .orderBy(desc(chatMessages.writtenAt), desc(chatMessages.id))
    .limit(limit);

  return newestFirst.toReversed();
}, dieOnDatabaseError);

export const tellMom = Effect.fn("tellMom")(function* tellMom({
  chatId,
  operationId,
  text,
}: TellMom) {
  yield* lockChat(chatId);
  yield* notify("bot_handoff", text, { idempotencyKey: `bot:${operationId}` });
}, transaction);

export const saveChatBasket = Effect.fn("saveChatBasket")(function* saveChatBasket({
  chatId,
  lines,
  ...details
}: SaveChatBasket) {
  const db = yield* Database;

  const [saved] = yield* db
    .update(chats)
    .set({ ...details, basket: lines })
    .where(eq(chats.id, chatId))
    .returning({ id: chats.id });

  yield* Effect.fromNullishOr(saved).pipe(Effect.mapError(() => new ChatNotFound({ chatId })));
}, dieOnDatabaseError);
