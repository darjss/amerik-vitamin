import type {
  Model,
  OpenAICompletionsOptions,
  TranscriptContext,
  Usage,
} from "@earendil-works/pi-ai";
import { stream } from "@earendil-works/pi-ai/api/openai-completions";
import { createModels, createProvider } from "@earendil-works/pi-ai/models";

import type { BotEnv } from "../infra/worker";

export const MODEL_ID = "gpt-6.1-terra";

export const NO_USAGE: Usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

const alwaysWithTool = (
  target: Model<"openai-completions">,
  context: TranscriptContext,
  options?: OpenAICompletionsOptions,
) => stream(target, context, { ...options, toolChoice: "required" });

export const connectModel = (env: BotEnv) => {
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

  return { model, models };
};
