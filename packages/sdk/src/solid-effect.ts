import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import type * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import {
  action,
  createContext,
  createMemo,
  createOptimistic,
  createSignal,
  onCleanup,
  refresh,
  useContext,
} from "solid-js";
import type { Refreshable } from "solid-js";

import type { ApiClient } from "./client";
import { failureOfCause } from "./failure";
import type { Failure, KnownError } from "./failure";
import { outOfReach } from "./format-effect";

export type AppServices = ApiClient;

export const RuntimeContext = createContext<ManagedRuntime.ManagedRuntime<AppServices, never>>();

export const createRuntime = <R>(layer: Layer.Layer<R>) => {
  const runtime = ManagedRuntime.make(layer);
  onCleanup(() => {
    Effect.runFork(runtime.disposeEffect);
  });

  return runtime;
};

const sanitizeCause = (cause: Cause.Cause<unknown>): Error => {
  const errorOption = Cause.findErrorOption(cause);

  return Option.match(errorOption, {
    onNone: () => {
      const squashed = Cause.squash(cause);

      return squashed instanceof Error ? squashed : new Error(String(squashed));
    },
    onSome: (error) =>
      Predicate.isTagged("RpcClientError")(error)
        ? new Error("Интернэт тасарсан. Дахин оролдоно уу.")
        : error instanceof Error
          ? error
          : new Error(String(error)),
  });
};

export const runEffect = <A, E>(effect: Effect.Effect<A, E, AppServices>): AsyncIterable<A> => {
  const runtime = useContext(RuntimeContext);

  return {
    [Symbol.asyncIterator]() {
      const fiber = runtime.runFork(effect);
      let yielded = false;
      let closed = false;
      const DONE = { done: true, value: undefined } as const;

      return {
        async next() {
          const runStep = async () => {
            const exit = await Effect.runPromise(Fiber.await(fiber));

            return closed
              ? DONE
              : Exit.isSuccess(exit)
                ? ((yielded = true), { done: false, value: exit.value })
                : (() => {
                    closed = true;

                    return Cause.hasInterruptsOnly(exit.cause)
                      ? DONE
                      : Promise.reject(sanitizeCause(exit.cause));
                  })();
          };

          return yielded || closed ? DONE : runStep();
        },
        async return() {
          const shouldInterrupt = !yielded && !closed;
          closed = true;
          await (shouldInterrupt ? Effect.runPromise(Fiber.interrupt(fiber)) : Promise.resolve());

          return DONE;
        },
      };
    },
  };
};

export const createAsync = <A, E>(effect: () => Effect.Effect<A, E, AppServices>) =>
  createMemo(() => runEffect(effect()));

export const createWrite = (options: { source?: Refreshable<unknown> } = {}) => {
  const runtime = useContext(RuntimeContext);
  const [busy, setBusy] = createOptimistic(false);
  const [failed, setFailed] = createSignal<Failure>();

  const write = action(async function* write<A, E extends KnownError>(
    effect: Effect.Effect<A, E, AppServices>,
    done: (value: A) => void,
  ) {
    setBusy(true);
    setFailed(undefined);
    const exit = await runtime.runPromiseExit(effect);
    yield;

    const _handled = Exit.isSuccess(exit)
      ? done(exit.value)
      : setFailed(failureOfCause(exit.cause));

    const shouldRefresh =
      options.source !== undefined && (Exit.isSuccess(exit) || !outOfReach(exit.cause));

    yield shouldRefresh && options.source !== undefined ? refresh(options.source) : undefined;
  });

  return { write, busy, failed, setFailed };
};
