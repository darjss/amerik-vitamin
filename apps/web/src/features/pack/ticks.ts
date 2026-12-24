import type { SetPackingTick } from "@amerik/contracts";
import { ApiClient, failureText, offline, RuntimeContext } from "@amerik/sdk";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import {
  action,
  createContext,
  createOptimisticStore,
  createSignal,
  createStore,
  useContext,
} from "solid-js";

import type { QueueOrder } from "./PackDispatch";

type QueueLine = QueueOrder["lines"][number];

type SavedTick = NonNullable<QueueLine["tick"]>;

type TickKey = Pick<SetPackingTick, "orderId" | "productId">;

const keyOf = ({ orderId, productId }: TickKey) => `${orderId}:${productId}`;

const newest = (saved: SavedTick | undefined, queued: SavedTick | null) =>
  saved !== undefined && (queued === null || saved.updatedAt >= queued.updatedAt) ? saved : queued;

export const createPackTicks = () => {
  const runtime = useContext(RuntimeContext);
  const [saving, setSaving] = createOptimisticStore<Record<string, SetPackingTick>>({});
  const [saved, setSaved] = createStore<Record<string, SavedTick>>({});
  const [failures, setFailures] = createStore<Record<string, string>>({});
  const [landed, setLanded] = createSignal(0);

  const save = action(async function* save(ticks: ReadonlyArray<SetPackingTick>) {
    setSaving((draft) => {
      for (const tick of ticks) draft[keyOf(tick)] = tick;
    });

    const results = await runtime.runPromise(
      Effect.forEach(
        ticks,
        (tick) =>
          Effect.exit(ApiClient.use((api) => api.setPackingTick(tick))).pipe(
            Effect.map((exit) => ({ key: keyOf(tick), exit })),
          ),
        { concurrency: 4 },
      ),
    );

    yield;

    setSaved((draft) => {
      for (const { key, exit } of results)
        draft[key] = Exit.isSuccess(exit) ? exit.value : draft[key];
    });
    setFailures((draft) => {
      for (const { key, exit } of results)
        draft[key] = Exit.isFailure(exit) ? failureText(exit.cause) : draft[key];
    });
    setLanded(
      (count) =>
        count + results.filter(({ exit }) => Exit.isSuccess(exit) || !offline(exit.cause)).length,
    );
  });

  const tick = (ticks: ReadonlyArray<SetPackingTick>) => {
    setFailures((draft) => {
      for (const entry of ticks) delete draft[keyOf(entry)];
    });
    void save(ticks);
  };

  return {
    line: (line: QueueLine) => {
      const key = keyOf(line);
      const known = newest(saved[key], line.tick);
      const shown = saving[key] ?? known;

      return {
        ...line,
        pickedQty: shown?.pickedQty ?? 0,
        bagged: shown?.bagged === true,
        shortageFlagged: (known?.shortageQty ?? 0) > 0,
        saving: saving[key] !== undefined,
        failure: failures[key],
      };
    },
    landed: () => (Object.keys(saving).length === 0 ? landed() : undefined),
    tick,
  };
};

export type PackLine = ReturnType<ReturnType<typeof createPackTicks>["line"]>;

export const PackTicks = createContext<ReturnType<typeof createPackTicks>>();
