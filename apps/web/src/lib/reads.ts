import { OrderId, ProductId } from "@amerik/contracts";
import type { ListOrders } from "@amerik/contracts";
import { ApiClient, failureOfCause, runEffect, RuntimeContext } from "@amerik/sdk";
import type { AppServices, KnownError } from "@amerik/sdk";
import type { RoutePreloadFuncArgs } from "@solidjs/router";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Schema from "effect/Schema";
import {
  createContext,
  createEffect,
  createMemo,
  createSignal,
  onSettled,
  refresh,
  useContext,
} from "solid-js";

const TAP_TO_PAGE_MS = 1000;

const keptFirst = <A>(kept: A, fresh: AsyncIterable<A>): AsyncIterable<A> => ({
  [Symbol.asyncIterator]() {
    const network = fresh[Symbol.asyncIterator]();
    const waiting = [kept];

    return {
      next: () =>
        waiting.length > 0
          ? Promise.resolve({ done: false, value: waiting.splice(0)[0] })
          : network.next(),
      return: () => network.return?.() ?? Promise.resolve({ done: true, value: undefined }),
    };
  },
});

const createKeptReads = () => {
  const runtime = useContext(RuntimeContext);
  const [unreachable, setUnreachable] = createSignal(false);
  const shownReads = new Set<() => void>();
  const forgets: Array<() => void> = [];

  const forget = () => {
    for (const drop of forgets) drop();
  };

  const reload = () => {
    for (const ask of shownReads) ask();
  };

  onSettled(() => {
    const onReturn = () => (document.visibilityState === "visible" ? reload() : undefined);
    document.addEventListener("visibilitychange", onReturn);

    return () => document.removeEventListener("visibilitychange", onReturn);
  });

  const read = <Args extends ReadonlyArray<unknown>, A extends object, E extends KnownError>(
    load: (...args: Args) => Effect.Effect<A, E, AppServices>,
  ) => {
    const kept = new Map<string, A>();
    const old = new WeakSet<A>();
    const early = new Map<string, Fiber.Fiber<A, E>>();

    forgets.push(() => {
      kept.clear();
      early.clear();
    });

    const fetch = (key: string, args: Args) =>
      load(...args).pipe(
        Effect.tap((value) =>
          Effect.sync(() => {
            kept.set(key, value);
            setUnreachable(false);
          }),
        ),
        Effect.tapCause((cause) =>
          Effect.sync(() => (failureOfCause(cause).action === "login" ? forget() : undefined)),
        ),
      );

    const fetchOrKeep = (key: string, args: Args) =>
      Effect.suspend(() => {
        const started = early.get(key);
        early.delete(key);

        return started === undefined ? fetch(key, args) : Fiber.join(started);
      }).pipe(
        Effect.catchCause((cause) => {
          const last = kept.get(key);

          return last !== undefined && failureOfCause(cause).action === "retry"
            ? Effect.sync(() => {
                setUnreachable(true);

                return last;
              })
            : Effect.failCause(cause);
        }),
      );

    const preload = (...args: Args) => {
      const key = JSON.stringify(args);

      const _started = early.has(key)
        ? undefined
        : (early.set(key, runtime.runFork(fetch(key, args))),
          setTimeout(() => early.delete(key), TAP_TO_PAGE_MS));
    };

    const createRead = (args: () => Args) => {
      let asked = "";

      const shown = createMemo(() => {
        const current = args();
        const key = JSON.stringify(current);
        const last = key === asked ? undefined : kept.get(key);
        asked = key;
        const fresh = runEffect(fetchOrKeep(key, current));

        return last === undefined ? fresh : (old.add(last), keptFirst(last, fresh));
      });

      createEffect(() => ({ key: JSON.stringify(args()), value: shown() }), {
        effect: ({ key, value }) => {
          kept.set(key, value);
        },
        error: () => {},
      });

      onSettled(() => {
        const ask = () => void refresh(shown);
        shownReads.add(ask);

        return () => {
          shownReads.delete(ask);
        };
      });

      return shown;
    };

    const createLazyRead = (args: () => Args) =>
      createMemo(
        () => {
          const current = args();
          const key = JSON.stringify(current);
          const last = kept.get(key);
          const fresh = runEffect(fetchOrKeep(key, current));

          return last === undefined ? fresh : keptFirst(last, fresh);
        },
        { lazy: true },
      );

    return { preload, createRead, createLazyRead, isOld: (value: A) => old.has(value) };
  };

  return { read, forget, reload, unreachable };
};

export const createReads = () => {
  const { read, ...controls } = createKeptReads();

  return {
    ...controls,
    home: read(() => ApiClient.use((api) => api.home())),
    storeConfig: read(() => ApiClient.use((api) => api.storeConfig())),
    khanCredits: read(() => ApiClient.use((api) => api.listUnmatchedKhanCredits())),
    packingQueue: read(() => ApiClient.use((api) => api.listPackingQueue())),
    orders: read((filter: ListOrders) => ApiClient.use((api) => api.listOrders(filter))),
    orderCounts: read(() => ApiClient.use((api) => api.orderCounts())),
    order: read((id: string | undefined) =>
      Schema.decodeUnknownEffect(OrderId)(id).pipe(
        Effect.flatMap((orderId) => ApiClient.use((api) => api.getOrder({ orderId }))),
      ),
    ),
    products: read(() => ApiClient.use((api) => api.listProducts())),
    product: read((id: string | undefined) =>
      Schema.decodeUnknownEffect(ProductId)(id).pipe(
        Effect.flatMap((productId) => ApiClient.use((api) => api.getProduct({ productId }))),
      ),
    ),
    catalogOptions: read(() => ApiClient.use((api) => api.catalogOptions())),
  };
};

export type AdminReads = ReturnType<typeof createReads>;

export const Reads = createContext<AdminReads>();

export const preloadWith =
  (start: (reads: AdminReads, args: RoutePreloadFuncArgs) => void) =>
  (args: RoutePreloadFuncArgs) =>
    args.intent === "initial" ? undefined : start(useContext(Reads), args);
