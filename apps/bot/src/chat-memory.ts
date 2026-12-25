import type {
  ChatId,
  ChatMessageId,
  ChatOperationId,
  MessengerPageId,
  ProductId,
} from "@amerik/contracts";
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Semaphore from "effect/Semaphore";

import { Messenger } from "./zernio";
import type { ConversationId } from "./zernio";

export type Visit = {
  readonly chatId: ChatId;
  readonly pageId: MessengerPageId;
  readonly psid: string;
  readonly writtenAt: Date;
  readonly conversationId?: ConversationId;
  readonly customerName?: string;
};

export type Run = {
  readonly operationId: ChatOperationId;
  readonly answersId: ChatMessageId;
  readonly messageIds: ReadonlyArray<ChatMessageId>;
};

type Memory = {
  readonly place: Omit<Visit, "writtenAt">;
  readonly since: Date;
  readonly life: string;
  readonly handled: ReadonlyArray<ChatMessageId>;
  readonly run: Run;
  readonly closed: ChatMessageId;
  readonly failed: {
    readonly run: Run;
    readonly tries: number;
    readonly retryAt: number;
  };
  readonly advertised: ReadonlyArray<ProductId>;
};

const HANDLED_LIMIT = 300;

export const chatMemory = (kv: SyncKvStorage) => ({
  get: <Key extends keyof Memory>(key: Key) => kv.get<Memory[Key]>(key),
  put: <Key extends keyof Memory>(key: Key, value: Memory[Key]) => kv.put(key, value),
  forget: (key: keyof Memory) => kv.delete(key),
  markHandled: (ids: ReadonlyArray<ChatMessageId>) =>
    kv.put(
      "handled",
      [...(kv.get<Memory["handled"]>("handled") ?? []), ...ids].slice(-HANDLED_LIMIT),
    ),
});

class ChatUnknown extends Data.TaggedError("ChatUnknown") {}

const makeChat = Effect.fn("bot.makeChat")(function* makeChat(kv: SyncKvStorage) {
  const messenger = yield* Messenger;
  const memory = chatMemory(kv);

  const thread = Effect.gen(function* openThread() {
    const place = yield* Effect.fromNullishOr(memory.get("place")).pipe(
      Effect.mapError(() => new ChatUnknown()),
    );

    const conversationId =
      place.conversationId ?? (yield* messenger.findConversation(place.pageId, place.psid));

    const found = { ...place, conversationId };
    memory.put("place", found);

    return found;
  });

  return { memory, thread, sending: yield* Semaphore.make(1) };
});

export class Chat extends Context.Service<Chat, Effect.Success<ReturnType<typeof makeChat>>>()(
  "amerik/bot/Chat",
) {}

export const chatLayer = (kv: SyncKvStorage) => Layer.effect(Chat, makeChat(kv));
