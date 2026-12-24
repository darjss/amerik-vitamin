import type { ApiClient } from "@amerik/sdk";
import type * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as ManagedRuntime from "effect/ManagedRuntime";
import type { RpcClientError } from "effect/rpc/RpcClientError";

import { describeFailure } from "../frames/describe-failure";
import { serverLayer } from "./binding";

const serverRuntime = ManagedRuntime.make(serverLayer);

export const runServerExit = <A, E>(effect: Effect.Effect<A, E, ApiClient>) =>
  serverRuntime.runPromiseExit(effect);

export const runServerEffect = async <A>(
  effect: Effect.Effect<A, RpcClientError, ApiClient>,
): Promise<A> => {
  const exit = await runServerExit(effect);

  return Exit.isSuccess(exit)
    ? exit.value
    : await Promise.reject(new Error(describeFailure(exit.cause).text));
};
