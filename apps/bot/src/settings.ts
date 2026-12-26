import * as Context from "effect/Context";
import * as Layer from "effect/Layer";

import type { BotEnv } from "../infra/worker";
import { pickupInfo } from "./copy";

export const commaList = (list: string) =>
  list
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

const readSettings = (env: BotEnv) => ({
  storeUrl: env.STORE_URL,
  photoHosts: commaList(env.PHOTO_HOSTS),
  isFollowUpOn: env.FOLLOW_UP === "on",
  pickupText: env.PICKUP_LANDMARK === "" ? undefined : pickupInfo(env.PICKUP_LANDMARK),
});

export class BotSettings extends Context.Service<BotSettings, ReturnType<typeof readSettings>>()(
  "amerik/bot/BotSettings",
) {}

export const settingsLayer = (env: BotEnv) => Layer.succeed(BotSettings, readSettings(env));
