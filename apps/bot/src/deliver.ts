import { ChatOperationId, SettleChatSend } from "@amerik/contracts";
import type { ChatMessage, ChatMessageId, ReserveChatSend } from "@amerik/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { Chat } from "./chat-memory";
import { Shop } from "./shop";
import { Messenger, Outgoing, SendResult } from "./zernio";
import type { ListedMessage } from "./zernio";

export type StoredMessage = typeof ChatMessage.Type;

export type Cause = {
  readonly operationId: ChatOperationId;
  readonly answersId: ChatMessageId | null;
};

export const step = (cause: Cause, name: string): Cause => ({
  operationId: ChatOperationId.make(`${cause.operationId}:${name}`),
  answersId: cause.answersId,
});

export const unanswering = (cause: Cause): Cause => ({ ...cause, answersId: null });

const CLOCK_SKEW_MS = 5000;

const MOM_LOOKBACK_MS = 5 * 60_000;

const META_AUTO_REPLIES = new Set([
  "sain baina uu? bid tanii asuultand udahgui tun udahgui hariulna.",
]);

const recordOf = Outgoing.$match({
  Text: ({ text }) => ({ text, attachments: [] }),
  Photo: ({ url }) => ({ text: null, attachments: [{ type: "image", url }] }),
  Cards: ({ cards }) => ({
    text: cards.map(({ title, subtitle }) => `${title} · ${subtitle}`).join("\n"),
    attachments: [{ type: "template", url: null }],
  }),
}) satisfies (message: Outgoing) => Pick<ReserveChatSend, "text" | "attachments">;

const isTemplate = (row: StoredMessage) => row.attachments.some(({ type }) => type === "template");

const isSameMessage = (row: StoredMessage, listed: ListedMessage) => {
  const attachments = listed.attachments ?? [];
  const title = row.text?.split(" · ")[0] ?? "";
  const quotedTitle = JSON.stringify(title).slice(1, -1);

  const sameContent = isTemplate(row)
    ? attachments.some(
        ({ payload, subject }) =>
          (JSON.stringify(payload) ?? "").includes(quotedTitle) || subject?.includes(title),
      )
    : row.text === null
      ? attachments.length > 0 && !listed.message
      : listed.message === row.text;

  return sameContent && listed.createdAt.getTime() >= row.writtenAt.getTime() - CLOCK_SKEW_MS;
};

const isFromMom = ({ sentVia, message }: ListedMessage) =>
  (sentVia === "human" || !sentVia) && !META_AUTO_REPLIES.has(message?.trim().toLowerCase() ?? "");

const { Sent, Uncertain } = SettleChatSend.fields.outcome.cases;

const settle = Effect.fn("bot.settle")(function* settle(
  operationId: ChatOperationId,
  outcome: SettleChatSend["outcome"],
) {
  const shop = yield* Shop;
  const { chatId } = yield* (yield* Chat).thread;

  yield* shop
    .settleChatSend({ chatId, operationId, outcome })
    .pipe(Effect.catchTags({ ChatNotFound: Effect.die, ChatSendNotFound: Effect.die }));
});

export const readThread = Effect.fn("bot.readThread")(function* readThread() {
  const { memory, thread } = yield* Chat;
  const shop = yield* Shop;
  const messenger = yield* Messenger;
  const { chatId, pageId, psid, conversationId } = yield* thread;

  const [page, listed] = yield* Effect.all(
    [
      shop.listChatMessages({ chatId, limit: 100 }),
      messenger.list({ pageId, conversationId }).pipe(
        Effect.tapError((error) => Effect.logWarning("Messenger history unavailable", error)),
        Effect.option,
      ),
    ],
    { concurrency: 2 },
  );

  const known = new Set(page.map(({ eventId }) => eventId));

  const unknown = Option.getOrElse(listed, () => []).filter(
    ({ id, direction }) => direction === "outgoing" && !known.has(id),
  );

  const claimed = new Set<ListedMessage["id"]>();

  const landed = page.flatMap((row) => {
    const { operationId } = row;

    const match =
      row.eventId === null
        ? unknown.find((message) => !claimed.has(message.id) && isSameMessage(row, message))
        : undefined;

    const _claimed = match === undefined ? claimed : claimed.add(match.id);

    return match === undefined || operationId === null ? [] : [{ operationId, eventId: match.id }];
  });

  yield* Effect.forEach(
    landed,
    ({ operationId, eventId }) => settle(operationId, Sent.make({ eventId })),
    { discard: true },
  );

  const since = (memory.get("since")?.getTime() ?? 0) - MOM_LOOKBACK_MS;

  const fromMom = unknown.filter(
    (message) =>
      !claimed.has(message.id) && isFromMom(message) && message.createdAt.getTime() >= since,
  );

  yield* Effect.forEach(
    fromMom,
    (message) =>
      shop.recordChatMessage({
        pageId,
        psid,
        eventId: message.id,
        sender: "mom",
        text: message.message ?? null,
        attachments: (message.attachments ?? []).map(({ type, url }) => ({
          type: type || "file",
          url: url ?? null,
        })),
        writtenAt: message.createdAt,
      }),
    { discard: true },
  );

  return {
    page:
      landed.length + fromMom.length === 0
        ? page
        : yield* shop.listChatMessages({ chatId, limit: 100 }),
    listed: Option.getOrElse(listed, () => []),
  };
});

export const catchUp = Effect.map(readThread(), ({ page }) => page);

export const customerTexts = Effect.map(readThread(), ({ page, listed }) => [
  ...page.flatMap(({ sender, text }) => (sender === "customer" ? (text ?? []) : [])),
  ...listed.flatMap(({ direction, message }) => (direction === "incoming" ? (message ?? []) : [])),
]);

export const tellMom = Effect.fn("bot.tellMom")(function* tellMom(
  operationId: ChatOperationId,
  text: string,
) {
  const shop = yield* Shop;
  const { chatId, customerName } = yield* (yield* Chat).thread;

  yield* shop
    .tellMom({
      chatId,
      operationId,
      text: `💬 ${customerName ?? "Харилцагч"}: ${text}`.slice(0, 2000),
    })
    .pipe(Effect.catchTags({ ChatNotFound: Effect.die }));
});

const giveUp = Effect.fn("bot.giveUp")(function* giveUp(
  operationId: ChatOperationId,
  message: Outgoing,
  why: string,
) {
  yield* settle(operationId, Uncertain.make({}));
  yield* tellMom(
    ChatOperationId.make(`${operationId}:unsure`),
    `${why} «${recordOf(message).text ?? "зураг"}»`,
  );
});

const hasLanded = (operationId: ChatOperationId) =>
  catchUp.pipe(
    Effect.map((page) =>
      page.some((row) => row.operationId === operationId && row.sendStatus === "sent"),
    ),
  );

const post = Effect.fn("bot.post")(function* post(message: Outgoing, { operationId }: Cause) {
  const messenger = yield* Messenger;
  const thread = yield* (yield* Chat).thread;

  yield* SendResult.$match(yield* messenger.send(thread, message, operationId), {
    Delivered: ({ eventId }) => settle(operationId, Sent.make({ eventId })),
    Refused: ({ status }) =>
      giveUp(operationId, message, `Messenger мессежийг хүлээж авсангүй (${status}):`),
    Unsure: () =>
      hasLanded(operationId).pipe(
        Effect.filterOrElse(
          (landed) => landed,
          () => hasLanded(operationId).pipe(Effect.delay("3 seconds")),
        ),
        Effect.flatMap((landed) =>
          landed
            ? Effect.void
            : giveUp(operationId, message, "Энэ мессеж хүрсэн эсэх тодорхойгүй:"),
        ),
      ),
  });
});

export const deliver = Effect.fn("bot.deliver")(function* deliver(message: Outgoing, cause: Cause) {
  const { memory, sending, thread } = yield* Chat;
  const shop = yield* Shop;
  const { chatId } = yield* thread;

  return yield* Effect.gen(function* sendOnce() {
    yield* catchUp;

    const standing = yield* shop.reserveChatSend({ chatId, ...cause, ...recordOf(message) }).pipe(
      Effect.as("reserved" as const),
      Effect.catchTags({
        ChatNotFound: Effect.die,
        ChatSendTaken: ({ status }) => Effect.succeed(status),
        MomHasChat: () => Effect.succeed("mom_has_chat" as const),
      }),
    );

    yield* post(message, cause).pipe(Effect.when(Effect.succeed(standing === "reserved")));

    yield* Effect.fromNullishOr(cause.answersId).pipe(
      Effect.map((answersId) => memory.put("closed", answersId)),
      Effect.option,
    );

    return standing === "mom_has_chat" ? standing : ("sent" as const);
  }).pipe(sending.withPermits(1));
});
