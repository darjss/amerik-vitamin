import { ChatAttachment, MessengerEventId, MessengerPageId } from "@amerik/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import type { BotEnv } from "../infra/worker";
import { commaList } from "./settings";
import { AdId, ConversationId } from "./zernio";

const optionalText = Schema.optional(Schema.NullOr(Schema.String));

const MessageReceived = Schema.Struct({
  event: Schema.Literal("message.received"),
  account: Schema.Struct({ id: MessengerPageId }),
  conversation: Schema.Struct({
    participantId: optionalText,
    participantName: optionalText,
    platformConversationId: optionalText,
  }),
  message: Schema.Struct({
    id: MessengerEventId,
    platformMessageId: Schema.optional(MessengerEventId),
    conversationId: ConversationId,
    platform: Schema.Literal("facebook"),
    direction: Schema.Literal("incoming"),
    text: optionalText,
    attachments: Schema.optional(Schema.Array(ChatAttachment)),
    sender: Schema.optional(Schema.Struct({ name: optionalText })),
    sentAt: Schema.optional(Schema.DateFromString),
  }),
  timestamp: Schema.DateFromString,
  metadata: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        postbackPayload: optionalText,
        quickReplyPayload: optionalText,
        quotedMessageId: optionalText,
        referral: Schema.optional(Schema.NullOr(Schema.Struct({ ad_id: Schema.optional(AdId) }))),
      }),
    ),
  ),
});

type MessageReceived = typeof MessageReceived.Type;

const decodeMessage = Schema.decodeUnknownOption(Schema.fromJsonString(MessageReceived));

const decodeUnreadable = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      event: Schema.Literal("message.received"),
      account: Schema.Struct({ id: MessengerPageId }),
      message: Schema.Struct({
        id: MessengerEventId,
        platform: Schema.Literal("facebook"),
        direction: Schema.Literal("incoming"),
      }),
    }),
  ),
);

const hmacKey = (secret: string) =>
  crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { hash: "SHA-256", name: "HMAC" },
    false,
    ["verify"],
  );

export const isSigned = (body: string, header: string | null, secret: string) =>
  Effect.promise(async () =>
    crypto.subtle.verify(
      "HMAC",
      await hmacKey(secret),
      Buffer.from((header ?? "").replace(/^sha256=/u, ""), "hex"),
      new TextEncoder().encode(body),
    ),
  );

const normalizeName = (name: string) => name.trim().toLowerCase().replaceAll(/\s+/gu, " ");

const isIgnored = ({ conversation, message }: MessageReceived, env: BotEnv) => {
  const ids = new Set(commaList(env.IGNORED_PARTICIPANT_IDS));
  const names = new Set(commaList(env.IGNORED_PARTICIPANT_NAMES).map(normalizeName));

  return (
    [message.conversationId, conversation.participantId, conversation.platformConversationId].some(
      (id) => ids.has(id ?? ""),
    ) ||
    [message.sender?.name, conversation.participantName].some((name) =>
      names.has(normalizeName(name ?? "")),
    )
  );
};

const isSticker = ({ type, url }: ChatAttachment) =>
  type === "sticker" || (type === "image" && (url ?? "").includes("/t39.1997-6/"));

const THUMBS_UP_STICKERS = ["/39178562_1505197616293642_", "/851587_369239346556147_"];

const stickerType = (url: string | null) =>
  THUMBS_UP_STICKERS.some((file) => url?.includes(file)) ? "thumbs_up" : "sticker";

const reference = (type: string, url: string | null | undefined) => (url ? [{ type, url }] : []);

const toIncoming = ({ account, conversation, message, metadata, timestamp }: MessageReceived) => ({
  pageId: account.id,
  psid: conversation.participantId ?? conversation.platformConversationId ?? message.conversationId,
  customerName: conversation.participantName ?? message.sender?.name ?? undefined,
  conversationId: message.conversationId,
  eventId: message.platformMessageId ?? message.id,
  text: message.text ?? null,
  attachments: [
    ...(message.attachments ?? []).map((attachment) =>
      isSticker(attachment)
        ? { type: stickerType(attachment.url), url: attachment.url }
        : attachment,
    ),
    ...reference("tap", metadata?.postbackPayload ?? metadata?.quickReplyPayload),
    ...reference("quote", metadata?.quotedMessageId),
    ...reference("ad", metadata?.referral?.ad_id),
  ],
  writtenAt: message.sentAt ?? timestamp,
});

const isServed = ({ account }: MessageReceived, env: BotEnv) =>
  commaList(env.ZERNIO_ACCOUNT_IDS).includes(account.id);

export const readIncoming = (body: string, env: BotEnv) =>
  decodeMessage(body).pipe(
    Option.filter((event) => isServed(event, env) && !isIgnored(event, env)),
    Option.map(toIncoming),
  );

export const logUnanswerable = (body: string, env: BotEnv) =>
  Option.match(decodeMessage(body), {
    onSome: (event) =>
      Effect.logError("Message on a page the bot does not serve", event.account.id).pipe(
        Effect.when(Effect.succeed(!isServed(event, env))),
        Effect.asVoid,
      ),
    onNone: () =>
      Option.match(decodeUnreadable(body), {
        onSome: ({ account, message }) =>
          Effect.logError("Message the bot could not read", account.id, message.id),
        onNone: () => Effect.void,
      }),
  });
