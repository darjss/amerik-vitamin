import type { SetPackingTick } from "@amerik/contracts";
import { ApiClient, failureOfCause, outOfReach, RuntimeContext } from "@amerik/sdk";
import type { Failure } from "@amerik/sdk";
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

export type QueueLine = QueueOrder["lines"][number];

type SavedTick = NonNullable<QueueLine["tick"]>;

type TickKey = Pick<SetPackingTick, "orderId" | "productId">;

const AFTER_PAINT_MS = 0;

const keyOf = ({ orderId, productId }: TickKey) => `${orderId}:${productId}`;

const newest = (saved: SavedTick | undefined, queued: SavedTick | null) =>
  saved !== undefined && (queued === null || saved.updatedAt >= queued.updatedAt) ? saved : queued;

export const createPackTicks = () => {
  const runtime = useContext(RuntimeContext);
  const [saving, setSaving] = createOptimisticStore<Record<string, SetPackingTick>>({});
  const [saved, setSaved] = createStore<Record<string, SavedTick>>({});
  const [failures, setFailures] = createStore<Record<string, Failure | undefined>>({});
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
      ).pipe(Effect.delay(AFTER_PAINT_MS)),
    );

    yield;

    setSaved((draft) => {
      for (const { key, exit } of results)
        draft[key] = Exit.isSuccess(exit) ? exit.value : draft[key];
    });
    setFailures((draft) => {
      for (const { key, exit } of results)
        draft[key] = Exit.isFailure(exit) ? failureOfCause(exit.cause) : undefined;
    });
    setLanded(
      (count) =>
        count +
        results.filter(({ exit }) => Exit.isSuccess(exit) || !outOfReach(exit.cause)).length,
    );
  });

  return {
    line: (line: QueueLine) => {
      const key = keyOf(line);
      const known = newest(saved[key], line.tick);
      const shown = saving[key] ?? known;

      return {
        pickedQty: shown?.pickedQty ?? 0,
        bagged: shown?.bagged === true,
        shortageFlagged: (known?.shortageQty ?? 0) > 0,
        saving: saving[key] !== undefined,
        failure: saving[key] === undefined ? failures[key] : undefined,
      };
    },
    landed: () => (Object.keys(saving).length === 0 ? landed() : undefined),
    save,
  };
};

type Ticks = ReturnType<typeof createPackTicks>;

export const PackTicks = createContext<Ticks>();

export const groupShelf = (orders: ReadonlyArray<QueueOrder>) => {
  const wanted = orders.flatMap(({ number, stockDeductedAt, lines }) =>
    lines.map((line) => ({
      number,
      line,
      setAside: stockDeductedAt === null ? 0 : line.quantity,
    })),
  );

  return [...Map.groupBy(wanted, ({ line }) => line.productId).values()]
    .map((lines) => ({
      ...lines[0].line,
      needed: lines.reduce((sum, { line }) => sum + line.quantity, 0),
      onShelf:
        lines[0].line.stock === null
          ? null
          : Math.max(0, lines[0].line.stock + lines.reduce((sum, line) => sum + line.setAside, 0)),
      lines,
    }))
    .sort((a, b) => a.nameMn.localeCompare(b.nameMn));
};

export type ShelfEntry = ReturnType<typeof groupShelf>[number];

export const shelfProgress = (entry: ShelfEntry, ticks: Ticks) => {
  const lines = entry.lines.map(({ line }) => ({ line, ...ticks.line(line) }));

  const picked = lines.reduce(
    (sum, { line, pickedQty }) => sum + Math.min(pickedQty, line.quantity),
    0,
  );

  return {
    lines,
    picked,
    done: picked >= entry.needed,
    shortageFlagged: lines.some((line) => line.shortageFlagged),
    saving: lines.some((line) => line.saving),
    failure: lines.find((line) => line.failure !== undefined)?.failure,
  };
};
