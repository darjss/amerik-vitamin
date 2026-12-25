import type { ChatOperationId } from "@amerik/contracts";
import type {
  Message,
  Model,
  OpenAICompletionsOptions,
  TranscriptContext,
  Usage,
} from "@earendil-works/pi-ai";
import { stream } from "@earendil-works/pi-ai/api/openai-completions";
import { createModels, createProvider } from "@earendil-works/pi-ai/models";
import {
  AssistantEntry,
  createRegistry,
  GenerationTask,
  Harness,
  hook,
  UserEntry,
} from "@earendil-works/pi-durable";
import { PiHarness } from "agents/harness/pi";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import type { BotEnv } from "../infra/worker";
import { Chat } from "./chat-memory";
import { findProduct, getChat, listOrders } from "./checkout";
import { BrainFailed } from "./conversation";
import type { Brain, HistoryLine } from "./conversation";
import { productTitle } from "./copy";
import { stateNote, systemPrompt } from "./prompt";
import { BotSettings } from "./settings";
import { Shop } from "./shop";
import { shopTools } from "./tools";
import type { BotServices } from "./tools";

const MODEL_ID = "gpt-6.1-terra";

const REQUEST_TIMEOUT_MS = 25_000;

const ANSWER_TIMEOUT_MS = 4 * 60_000;

const TURNS_IN_CONTEXT = 15;

const TURNS_WITH_PHOTOS = 3;

const NO_USAGE: Usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

type RunEffect = <A, E>(effect: Effect.Effect<A, E, BotServices>) => Promise<A>;

const currentState = Effect.gen(function* currentState() {
  const { memory } = yield* Chat;
  const { basket } = yield* getChat();
  const orders = yield* listOrders();
  const advertised = memory.get("advertised") ?? [];

  const isAdOnly = basket.lines.every(({ productId }) => advertised.includes(productId));

  const wanted = [...new Set([...basket.lines.map(({ productId }) => productId), ...advertised])];

  const products = (yield* Effect.forEach(wanted, findProduct, { concurrency: 4 })).flatMap(
    (product) => product.pipe(Option.toArray),
  );

  return stateNote({
    now: yield* DateTime.now,
    basket,
    basketNames: new Map(products.map((product) => [product.id, productTitle(product)])),
    orders,
    advertised: isAdOnly ? products.filter(({ id }) => advertised.includes(id)) : [],
  });
});

const currentPrompt = Effect.gen(function* currentPrompt() {
  const config = yield* (yield* Shop).storeConfig();
  const { deliveryFee } = yield* getChat();

  const { storeUrl } = yield* BotSettings;

  return systemPrompt(config, deliveryFee, storeUrl);
});

const withoutPhotos = (message: Message): Message =>
  message.role === "user" && message.content instanceof Array
    ? {
        ...message,
        content: message.content.map((part) =>
          part.type === "image" ? { type: "text" as const, text: "[зураг]" } : part,
        ),
      }
    : message;

const recentWithState = (messages: ReadonlyArray<Message>, state: string) => {
  const asked = messages.flatMap(({ role }, index) => (role === "user" ? [index] : []));
  const last = asked.at(-1) ?? messages.length;
  const start = asked.at(-TURNS_IN_CONTEXT) ?? 0;
  const photosFrom = asked.at(-TURNS_WITH_PHOTOS) ?? 0;

  return [
    ...messages.filter(({ role }, index) => index < start && role === "system"),
    ...messages.slice(start, photosFrom).map(withoutPhotos),
    ...messages.slice(photosFrom, last),
    { role: "user" as const, content: state, timestamp: messages[last]?.timestamp ?? 0 },
    ...messages.slice(last),
  ];
};

export const createHarness = (env: BotEnv, run: RunEffect) => {
  const model: Model<"openai-completions"> = {
    id: MODEL_ID,
    name: MODEL_ID,
    api: "openai-completions",
    provider: "proxy",
    baseUrl: env.MODEL_BASE_URL,
    reasoning: true,
    thinkingLevelMap: { off: "none" },
    input: ["text", "image"],
    cost: NO_USAGE.cost,
    contextWindow: 128_000,
    maxTokens: 4000,
  };

  const alwaysWithTool = (
    target: Model<"openai-completions">,
    context: TranscriptContext,
    options?: OpenAICompletionsOptions,
  ) => stream(target, context, { ...options, toolChoice: "required" });

  const models = createModels();

  models.setProvider(
    createProvider({
      id: "proxy",
      auth: {
        apiKey: {
          name: "Proxy",
          resolve: () => Promise.resolve({ auth: { apiKey: env.MODEL_API_KEY } }),
        },
      },
      models: [model],
      api: {
        stream: alwaysWithTool,
        streamSimple: alwaysWithTool,
      },
    }),
  );

  const registry = createRegistry();

  registry.install({
    name: "shop",
    sections: [{ key: "shop", tag: false, render: () => run(currentPrompt) }],
    tools: shopTools(run),
    hooks: [
      hook(GenerationTask, {
        beforeRequest: async ({ messages }) => ({
          messages: recentWithState(messages, await run(currentState)),
        }),
      }),
    ],
  });

  return new PiHarness({
    defaults: { model, thinkingLevel: "off", maxTurns: 8 },
    harness: ({ storage, context, instrument }) =>
      Harness.open(
        storage,
        instrument({
          models,
          registry,
          settings: {
            stream: { timeoutMs: REQUEST_TIMEOUT_MS, maxRetries: 0 },
            retry: { enabled: true, maxRetries: 2, baseDelayMs: 1000 },
            compaction: { enabled: false },
            toolExecution: "sequential",
            afterFailedRun: "continue",
          },
          onReport: (report) =>
            void run(Effect.logWarning("Pi report", report.kind, String(report.error))),
        }),
        context,
      ),
  });
};

const attempt = <A>(work: () => Promise<A>) =>
  Effect.tryPromise({ try: work, catch: (cause) => new BrainFailed({ cause }) });

export const createBrain = (harness: PiHarness, forget: () => Promise<void>): Brain => {
  const settled = (operationId: ChatOperationId) =>
    attempt(() =>
      harness.wait(operationId, { signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS) }),
    ).pipe(
      Effect.map(({ status, text, reason }) => ({
        text,
        failure: status === "done" ? undefined : (reason ?? "unanswered"),
      })),
    );

  const seedEntry = ({ from, text, at }: HistoryLine) =>
    from === "customer"
      ? {
          entry: UserEntry,
          model: [{ role: "user" as const, content: text, timestamp: at.getTime() }],
        }
      : {
          entry: AssistantEntry,
          model: [
            {
              role: "assistant" as const,
              content: [{ type: "text" as const, text }],
              api: "openai-completions" as const,
              provider: "proxy",
              model: MODEL_ID,
              usage: NO_USAGE,
              stopReason: "stop" as const,
              timestamp: at.getTime(),
            },
          ],
        };

  return {
    seed: (history) =>
      attempt(async () => {
        await harness.root({
          init: async (tx, conversation) => {
            for (const { entry, model } of history.map(seedEntry)) {
              await tx.appendEntry(entry, conversation, { model });
            }
          },
        });
      }),
    answer: (input, operationId) =>
      attempt(() => harness.submit([...input], { operationId })).pipe(
        Effect.andThen(settled(operationId)),
      ),
    answerAgain: (operationId) =>
      attempt(() => harness.continue({ operationId })).pipe(Effect.andThen(settled(operationId))),
    forget: Effect.promise(forget),
  };
};
