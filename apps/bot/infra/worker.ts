import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Config from "effect/Config";

import type { CustomerChat } from "../src/index";

const optional = (name: string) => Config.String(name).pipe(Config.withDefault(""));

export const botWorker = <Api extends Cloudflare.Worker>(api: Api) =>
  Cloudflare.Worker("Bot", {
    main: new URL("../src/index.ts", import.meta.url).pathname,
    compatibility: { date: "2026-09-08", flags: ["nodejs_compat"] },
    crons: ["* * * * *"],
    env: {
      API: api,
      CHAT: Cloudflare.DurableObject<CustomerChat>("CustomerChat"),
      MESSENGER_BOT_API_TOKEN: Config.Redacted("MESSENGER_BOT_API_TOKEN"),
      ZERNIO_API_KEY: Config.Redacted("ZERNIO_API_KEY"),
      ZERNIO_WEBHOOK_SECRET: Config.Redacted("ZERNIO_WEBHOOK_SECRET"),
      ZERNIO_ACCOUNT_IDS: Config.String("ZERNIO_ACCOUNT_IDS"),
      ZERNIO_BASE_URL: Config.String("ZERNIO_BASE_URL").pipe(
        Config.withDefault("https://zernio.com/api"),
      ),
      MODEL_BASE_URL: Config.String("BOT_MODEL_BASE_URL"),
      MODEL_API_KEY: Config.Redacted("BOT_MODEL_API_KEY"),
      STORE_URL: Config.String("STORE_URL"),
      PHOTO_HOSTS: Config.String("PHOTO_HOSTS").pipe(Config.withDefault(".fbcdn.net,.fbsbx.com")),
      PICKUP_LANDMARK: optional("PICKUP_LANDMARK"),
      FOLLOW_UP: optional("BOT_FOLLOW_UP"),
      IGNORED_PARTICIPANT_IDS: optional("IGNORED_PARTICIPANT_IDS"),
      IGNORED_PARTICIPANT_NAMES: optional("IGNORED_PARTICIPANT_NAMES"),
    },
    observability: {
      enabled: true,
      logs: { enabled: true, invocationLogs: true },
      traces: { enabled: true },
    },
  });

export type BotEnv = Omit<Cloudflare.InferEnv<ReturnType<typeof botWorker>>, "API"> & {
  readonly API: Fetcher;
};
