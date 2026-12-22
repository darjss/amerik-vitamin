import type { ApiClient } from "@amerik/sdk";
import type * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as ManagedRuntime from "effect/ManagedRuntime";

import { serverFailureText } from "../frames/server-time";
import { serverLayer } from "./binding";

const serverRuntime = ManagedRuntime.make(serverLayer);

export const runServerExit = <A, E>(effect: Effect.Effect<A, E, ApiClient>) =>
  serverRuntime.runPromiseExit(effect);

export const runServerEffect = async <A, E extends { readonly _tag: string }>(
  effect: Effect.Effect<A, E, ApiClient>,
): Promise<A> => {
  const exit = await runServerExit(effect);

  return Exit.isSuccess(exit)
    ? exit.value
    : await Promise.reject(new Error(serverFailureText(exit.cause)));
};
