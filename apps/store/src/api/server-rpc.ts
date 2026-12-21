import type { ApiClient } from "@amerik/sdk";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";

import { serverFailureText } from "../frames/server-time";
import { serverLayer } from "./binding";

export const runServerExit = <A, E>(effect: Effect.Effect<A, E, ApiClient>) =>
  Effect.runPromiseExit(effect.pipe(Effect.provide(serverLayer)));

export const runServerEffect = async <A, E extends { readonly _tag: string }>(
  effect: Effect.Effect<A, E, ApiClient>,
): Promise<A> => {
  const exit = await runServerExit(effect);

  return Exit.isSuccess(exit)
    ? exit.value
    : await Promise.reject(new Error(serverFailureText(exit.cause)));
};
