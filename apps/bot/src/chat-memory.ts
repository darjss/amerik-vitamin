import type {
  ChatId,
  ChatMessageId,
  ChatOperationId,
  MessengerPageId,
  ProductId,
} from "@amerik/contracts";
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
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

export type Handoff = {
  readonly operationId: ChatOperationId;
  readonly note: string;
  readonly at: number;
};

export type SalesReading = {
  readonly messageIds: ReadonlyArray<ChatMessageId>;
  readonly isUnclear: boolean;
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
  readonly tries: number;
  readonly handoffs: ReadonlyArray<Handoff>;
  readonly advertised: ReadonlyArray<ProductId>;
  readonly warned: { readonly address: string; readonly operationId: ChatOperationId };
  readonly sales: SalesReading;
  readonly followedUp: true;
  readonly askedMomAt: number;
};

const OUTLIVES_REBUILD: ReadonlySet<string> = new Set<keyof Memory>([
  "place",
  "tries",
  "handoffs",
  "sales",
  "followedUp",
  "askedMomAt",
]);

const HANDLED_LIMIT = 300;

export const chatMemory = (kv: SyncKvStorage) => ({
  get: <Key extends keyof Memory>(key: Key) => kv.get<Memory[Key]>(key),
  put: <Key extends keyof Memory>(key: Key, value: Memory[Key]) => kv.put(key, value),
  forget: (key: keyof Memory) => kv.delete(key),
  outlivesRebuild: () => [...kv.list()].filter(([key]) => OUTLIVES_REBUILD.has(key)),
  markHandled: (ids: ReadonlyArray<ChatMessageId>) =>
    kv.put(
      "handled",
      [...(kv.get<Memory["handled"]>("handled") ?? []), ...ids].slice(-HANDLED_LIMIT),
    ),
});

class JobNotPlanned extends Data.TaggedError("JobNotPlanned")<{ readonly cause: unknown }> {}

class ChatUnknown extends Data.TaggedError("ChatUnknown") {}

export const MOM_ANSWERS_WITHIN_MS = 15 * 60_000;

const LOOK_FOR_SALES_AFTER_MS = 5 * 60_000;

export const FOLLOW_UP_AFTER_MS = 3 * 60 * 60_000;

export type Job = "remindMom" | "lookForSales" | "followUp";

type PlanJob = (job: Job, time: number) => Promise<void>;

const makeChat = Effect.fn("bot.makeChat")(function* makeChat(kv: SyncKvStorage, planJob: PlanJob) {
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

  const planReminder = Effect.suspend(() =>
    Option.match(Option.fromNullishOr(memory.get("handoffs")?.[0]), {
      onNone: () => Effect.void,
      onSome: ({ at }) => Effect.promise(() => planJob("remindMom", at + MOM_ANSWERS_WITHIN_MS)),
    }),
  );

  const planLater = (job: Job, afterMs: number) =>
    Effect.flatMap(DateTime.now, (now) =>
      Effect.tryPromise({
        try: () => planJob(job, DateTime.toEpochMillis(now) + afterMs),
        catch: (cause) => new JobNotPlanned({ cause }),
      }),
    ).pipe(Effect.ignore({ log: true }));

  const planLook = Effect.andThen(
    planLater("lookForSales", LOOK_FOR_SALES_AFTER_MS),
    planLater("followUp", FOLLOW_UP_AFTER_MS),
  );

  const awaitMom = Effect.fn("bot.awaitMom")(function* awaitMom(
    handoff: Pick<Handoff, "operationId" | "note">,
  ) {
    const at = DateTime.toEpochMillis(yield* DateTime.now);
    const others = memory.get("handoffs") ?? [];
    memory.put("askedMomAt", at);

    memory.put(
      "handoffs",
      others.some(({ operationId }) => operationId === handoff.operationId)
        ? others
        : [...others, { ...handoff, at }],
    );

    yield* planReminder;
  });

  return { memory, thread, awaitMom, planReminder, planLook, sending: yield* Semaphore.make(1) };
});

export class Chat extends Context.Service<Chat, Effect.Success<ReturnType<typeof makeChat>>>()(
  "amerik/bot/Chat",
) {}

export const chatLayer = (kv: SyncKvStorage, planJob: PlanJob) =>
  Layer.effect(Chat, makeChat(kv, planJob));
