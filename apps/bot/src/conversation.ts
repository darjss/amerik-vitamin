import { ChatOperationId } from "@amerik/contracts";
import type { ChatMessageId } from "@amerik/contracts";
import type { ImageContent, TextContent } from "@earendil-works/pi-ai";
import * as Array from "effect/Array";
import * as Data from "effect/Data";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import * as Option from "effect/Option";

import { Chat } from "./chat-memory";
import type { Run, Visit } from "./chat-memory";
import { confirmOrder, getChat, say } from "./checkout";
import { HANDOFF, IMAGE_UNREADABLE } from "./copy";
import { isAffirmativeConfirm } from "./customer-text";
import { catchUp, tellMom } from "./deliver";
import type { Cause, StoredMessage } from "./deliver";
import { readPhotos } from "./photos";
import { Shop } from "./shop";
import { handleTap } from "./taps";
import { AdId, Messenger } from "./zernio";

export class BrainFailed extends Data.TaggedError("BrainFailed")<{ readonly cause: unknown }> {}

export type HistoryLine = {
  readonly from: "customer" | "shop";
  readonly text: string;
  readonly at: Date;
};

type RunOutcome = {
  readonly text: string | undefined;
  readonly failure: string | undefined;
};

export type Brain = {
  readonly seed: (history: ReadonlyArray<HistoryLine>) => Effect.Effect<void, BrainFailed>;
  readonly answer: (
    input: ReadonlyArray<TextContent | ImageContent>,
    operationId: ChatOperationId,
  ) => Effect.Effect<RunOutcome, BrainFailed>;
  readonly answerAgain: (operationId: ChatOperationId) => Effect.Effect<RunOutcome, BrainFailed>;
  readonly forget: Effect.Effect<void>;
};

const CONFIRM_TTL_MS = 30 * 60_000;

const HISTORY_LINES = 20;

const BURST_QUIET = "2500 millis";

const PROMPT_OPERATION = /:prompt:([0-9a-f]+:[0-9a-f]+)$/u;

const attachmentOf = (message: StoredMessage, type: string) =>
  message.attachments.find((attachment) => attachment.type === type)?.url ?? undefined;

const photosOf = ({ attachments }: StoredMessage) =>
  attachments.flatMap(({ type, url }) => (type === "image" && url !== null ? [url] : []));

const MEDIA_LABELS = new Map([
  ["sticker", "[стикер]"],
  ["thumbs_up", "👍"],
  ["image", "[зураг]"],
  ["template", "[карт]"],
  ["video", "[видео]"],
  ["audio", "[дуут мессеж]"],
  ["file", "[файл]"],
  ["share", "[хуваалцсан пост]"],
]);

const plainText = ({ text, attachments }: StoredMessage) =>
  [text ?? "", ...attachments.map(({ type }) => MEDIA_LABELS.get(type) ?? "")]
    .filter(Boolean)
    .join("\n");

const quotedText = (message: StoredMessage, page: ReadonlyArray<StoredMessage>) => {
  const quotedId = attachmentOf(message, "quote");
  const quoted = page.find(({ eventId }) => eventId !== null && eventId === quotedId);

  return quoted === undefined ? [] : [`[Хариулсан мессеж: "${plainText(quoted).slice(0, 200)}"]`];
};

const spoken = (message: StoredMessage, page: ReadonlyArray<StoredMessage>) =>
  Match.value(message.sender).pipe(
    Match.when("customer", () => [...quotedText(message, page), plainText(message)].join("\n")),
    Match.when("mom", () => `[Дэлгүүрээс бичсэн: "${plainText(message)}"]`),
    Match.when("bot", () => `[Бид бичсэн: "${plainText(message)}"]`),
    Match.exhaustive,
  );

const remember = Effect.fn("bot.remember")(function* remember({ writtenAt, ...visit }: Visit) {
  const { memory } = yield* Chat;
  const since = memory.get("since") ?? writtenAt;
  memory.put("place", {
    ...memory.get("place"),
    ...visit,
    conversationId: visit.conversationId ?? memory.get("place")?.conversationId,
    customerName: visit.customerName ?? memory.get("place")?.customerName,
  });
  memory.put("since", since < writtenAt ? since : writtenAt);
  memory.put("life", memory.get("life") ?? crypto.randomUUID().slice(0, 8));
});

const seedMemory = Effect.fn("bot.seedMemory")(function* seedMemory(
  brain: Brain,
  page: ReadonlyArray<StoredMessage>,
) {
  const { memory, thread } = yield* Chat;
  const messenger = yield* Messenger;
  const since = memory.get("since")?.getTime() ?? 0;
  const older = page.filter(({ writtenAt }) => writtenAt.getTime() < since);

  const stored = older.map((message): HistoryLine => ({
    from: message.sender === "customer" ? "customer" : "shop",
    text: plainText(message),
    at: message.writtenAt,
  }));

  const history = stored.some(({ from }) => from === "customer")
    ? stored
    : (yield* messenger.list(yield* thread).pipe(
        Effect.tapError((error) => Effect.logWarning("No history to start from", error)),
        Effect.orElseSucceed(() => []),
      ))
        .filter(({ createdAt }) => createdAt.getTime() < since)
        .map((message): HistoryLine => ({
          from: message.direction === "incoming" ? "customer" : "shop",
          text: message.message || "[зураг]",
          at: message.createdAt,
        }));

  yield* brain
    .seed(history.slice(-HISTORY_LINES).map((line) => ({ ...line, text: line.text.slice(0, 500) })))
    .pipe(Effect.ignore({ log: true }));

  memory.markHandled(older.map(({ id }) => id));
});

const RETRY_CAP_MINUTES = 60;

const TRIES_BEFORE_MOM = 3;

const recover = Effect.fn("bot.recover")(function* recover(run: Run, failure: string) {
  const { memory, thread } = yield* Chat;
  const { chatId } = yield* thread;
  const now = yield* DateTime.now;
  const tries = (memory.get("tries") ?? 0) + 1;
  const waitMinutes = Math.min(2 ** (tries - 1), RETRY_CAP_MINUTES);

  yield* Effect.logError("The model did not answer", { chatId, failure, tries });
  memory.put("tries", tries);
  memory.put("failed", { run, tries, retryAt: DateTime.toEpochMillis(now) + waitMinutes * 60_000 });

  yield* say(HANDOFF, {
    operationId: ChatOperationId.make(`${chatId}:hold:${run.answersId}`),
    answersId: null,
  }).pipe(Effect.when(Effect.succeed(tries === 1)));

  yield* tellMom(
    ChatOperationId.make(`model-down:${DateTime.formatIso(now).slice(0, 13)}`),
    `бот хариулж чадахгүй байна (${failure.slice(0, 100)}). Чатуудаа шалгаарай, бот дахин оролдож байгаа.`,
  );

  yield* tellMom(
    ChatOperationId.make(`${chatId}:stuck:${run.answersId}`),
    "бот 3 удаа оролдоод хариулж чадсангүй. Энэ чатад өөрөө хариулаарай.",
  ).pipe(Effect.when(Effect.succeed(tries === TRIES_BEFORE_MOM)));
});

const finish = Effect.fn("bot.finish")(function* finish(run: Run, outcome: RunOutcome) {
  const { memory } = yield* Chat;
  const text = outcome.text?.trim() ?? "";
  const isAnswered = () => memory.get("closed") === run.answersId;

  yield* say(text, {
    operationId: ChatOperationId.make(`${run.operationId}:plain`),
    answersId: run.answersId,
  }).pipe(Effect.when(Effect.sync(() => !isAnswered() && text !== "")));

  yield* isAnswered()
    ? Effect.sync(() => [memory.forget("failed"), memory.forget("tries")])
    : recover(run, outcome.failure ?? "хариу бичсэнгүй");

  memory.forget("run");
});

const brokenBrain = Effect.fn("bot.brokenBrain")(function* brokenBrain(
  brain: Brain,
  run: Run,
  error: BrainFailed,
) {
  yield* recover(run, String(error.cause));
  yield* brain.forget;
});

const converse = Effect.fn("bot.converse")(function* converse(
  brain: Brain,
  run: Run,
  page: ReadonlyArray<StoredMessage>,
) {
  const { memory, thread } = yield* Chat;
  const messenger = yield* Messenger;
  const messages = page.filter(({ id }) => run.messageIds.includes(id));
  memory.put("run", run);

  const place = yield* thread;
  yield* Effect.forkChild(messenger.typing(place));
  const wanted = messages.flatMap(photosOf);
  const photos = yield* readPhotos(wanted);
  const text = messages.map((message) => spoken(message, page)).join("\n");

  const onlyBrokenPhotos =
    wanted.length > 0 && photos.length === 0 && messages.every((message) => !message.text);

  yield* onlyBrokenPhotos
    ? say(IMAGE_UNREADABLE, run).pipe(Effect.andThen(Effect.sync(() => memory.forget("run"))))
    : brain
        .answer(
          [{ type: "text", text: text === "" ? "[хоосон мессеж]" : text }, ...photos],
          run.operationId,
        )
        .pipe(
          Effect.flatMap((outcome) => finish(run, outcome)),
          Effect.catchTags({ BrainFailed: (error) => brokenBrain(brain, run, error) }),
        );

  memory.markHandled(run.messageIds);
});

const summaryBefore = (message: StoredMessage, page: ReadonlyArray<StoredMessage>) => {
  const before = page.slice(0, page.indexOf(message));
  const last = before.findLast(({ sender }) => sender !== "customer");
  const quotedId = attachmentOf(message, "quote");
  const isFresh = (at: Date) => message.writtenAt.getTime() - at.getTime() < CONFIRM_TTL_MS;

  return last !== undefined &&
    isFresh(last.writtenAt) &&
    (quotedId === undefined || quotedId === last.eventId)
    ? PROMPT_OPERATION.exec(last.operationId ?? "")?.[1]
    : undefined;
};

const isPlainYes = (message: StoredMessage) =>
  message.attachments.every(({ type }) => type === "quote" || type === "thumbs_up") &&
  isAffirmativeConfirm(plainText(message));

const findAdvertised = Effect.fn("bot.findAdvertised")(function* findAdvertised(adId: AdId) {
  const { memory } = yield* Chat;
  const shop = yield* Shop;
  const text = yield* (yield* Messenger).adText(adId);
  const slugs = [...text.matchAll(/#p[:-]?([a-z0-9-]+)/gu)].map(([, slug = ""]) => slug);

  const found = yield* Effect.forEach(slugs.slice(0, 6), (slug) =>
    shop.getStoreProduct({ slug }).pipe(Effect.option),
  );

  memory.put(
    "advertised",
    Array.getSomes(found).flatMap((lookup) =>
      Match.valueTags(lookup, { Product: ({ product }) => [product.id], Redirect: () => [] }),
    ),
  );
});

const readWaiting = Effect.fn("bot.readWaiting")(function* readWaiting(
  page: ReadonlyArray<StoredMessage>,
) {
  const { memory } = yield* Chat;
  const since = memory.get("since")?.getTime() ?? 0;
  const handled = new Set<ChatMessageId>(memory.get("handled"));

  const waiting = page.filter(
    ({ id, writtenAt }) => writtenAt.getTime() >= since && !handled.has(id),
  );

  return { waiting, asked: waiting.filter(({ sender }) => sender === "customer") };
});

const untilQuiet = Effect.gen(function* untilQuiet() {
  const shop = yield* Shop;
  const { chatId } = yield* (yield* Chat).thread;

  const readAsked = shop.listChatMessages({ chatId, limit: 100 }).pipe(
    Effect.flatMap(readWaiting),
    Effect.map(({ asked }) => asked),
  );

  const before = yield* readAsked;
  yield* Effect.sleep(BURST_QUIET);
  const asked = yield* readAsked;

  return (
    asked.length > before.length &&
    asked.every((message) => attachmentOf(message, "tap") === undefined)
  );
}).pipe(Effect.repeat({ while: (isStillWriting) => isStillWriting }));

const answerNext = Effect.fn("bot.answerNext")(function* answerNext(
  brain: Brain,
  page: ReadonlyArray<StoredMessage>,
) {
  const { memory, thread } = yield* Chat;
  const { chatId } = yield* thread;
  const { waiting, asked } = yield* readWaiting(page);
  const adIds = asked.flatMap((message) => attachmentOf(message, "ad") ?? []).slice(-1);

  yield* Effect.forEach(adIds, (adId) => findAdvertised(AdId.make(adId)), { discard: true }).pipe(
    Effect.ignore({ log: true }),
  );
  const [first] = asked;
  const firstTap = asked.findIndex((message) => attachmentOf(message, "tap") !== undefined);
  const group = firstTap === -1 ? asked : asked.slice(0, firstTap);

  const byCode = (message: StoredMessage, act: (cause: Cause) => ReturnType<typeof handleTap>) =>
    act({
      operationId: ChatOperationId.make(`${chatId}:event:${message.eventId ?? message.id}`),
      answersId: message.id,
    }).pipe(Effect.andThen(Effect.sync(() => memory.markHandled([message.id]))));

  const askBrain = (last: StoredMessage) => {
    const context = waiting.filter(
      ({ sender, operationId, writtenAt }) =>
        writtenAt <= last.writtenAt &&
        (sender === "mom" || (sender === "bot" && operationId?.includes(":event:"))),
    );

    const included = new Set([...context, ...group].map(({ id }) => id));

    return converse(
      brain,
      {
        operationId: ChatOperationId.make(`${chatId}:run:${last.eventId ?? last.id}`),
        answersId: last.id,
        messageIds: page.flatMap(({ id }) => (included.has(id) ? [id] : [])),
      },
      page,
    );
  };

  const respond = (message: StoredMessage) => {
    const tap = attachmentOf(message, "tap");
    const summary = asked.every(isPlainYes) ? summaryBefore(message, page) : undefined;

    return tap !== undefined
      ? byCode(message, (cause) => handleTap(tap, cause))
      : summary !== undefined
        ? byCode(message, (cause) => confirmOrder(summary, cause))
        : askBrain(group.at(-1) ?? message);
  };

  return yield* Option.match(Option.fromNullishOr(first), {
    onNone: () => Effect.succeed(false),
    onSome: (message) => respond(message).pipe(Effect.as(true)),
  });
});

const retryFailed = Effect.fn("bot.retryFailed")(function* retryFailed(brain: Brain) {
  const { memory } = yield* Chat;
  const failed = memory.get("failed");
  const now = DateTime.toEpochMillis(yield* DateTime.now);

  yield* failed === undefined || now < failed.retryAt
    ? Effect.void
    : Effect.suspend(() => {
        const { run, tries } = failed;
        memory.put("run", run);

        return brain.answerAgain(ChatOperationId.make(`${run.operationId}:again:${tries}`)).pipe(
          Effect.flatMap((outcome) => finish(run, outcome)),
          Effect.catchTags({ BrainFailed: (error) => brokenBrain(brain, run, error) }),
        );
      });
});

const takeTurn = Effect.fn("bot.takeTurn")(function* takeTurn(brain: Brain) {
  const { memory } = yield* Chat;
  const first = yield* catchUp;
  yield* seedMemory(brain, first).pipe(
    Effect.when(Effect.sync(() => memory.get("handled") === undefined)),
  );
  const run = memory.get("run");
  const { asked } = yield* readWaiting(first);

  const mayWriteMore =
    run === undefined &&
    asked.length > 0 &&
    asked.every((message) => attachmentOf(message, "tap") === undefined);

  const page = yield* mayWriteMore
    ? untilQuiet.pipe(Effect.andThen(catchUp))
    : Effect.succeed(first);

  const { next } = yield* getChat();

  return yield* Match.valueTags(next, {
    WakeAt: () => Effect.succeed(false),
    Answer: () =>
      run === undefined
        ? answerNext(brain, page)
        : converse(brain, run, page).pipe(Effect.as(true)),
  });
});

export const attend = Effect.fn("bot.attend")(function* attend(brain: Brain, visit: Visit) {
  yield* remember(visit);
  yield* takeTurn(brain).pipe(Effect.repeat({ while: (hasMore) => hasMore }));
  yield* retryFailed(brain);
});
