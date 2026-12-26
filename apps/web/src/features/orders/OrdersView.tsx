import { TuDeliveryUnavailable } from "@amerik/contracts";
import type {
  Fulfillment,
  ManualPayment,
  OrderDetail,
  OrderId,
  OrderStatus,
  OrderSummary,
  PaymentTerms,
  TuDispatchRefused,
  TuDispatchResult,
} from "@amerik/contracts";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Match from "effect/Match";
import {
  action,
  createContext,
  createOptimisticStore,
  createSignal,
  createStore,
  For,
  Show,
  useContext,
} from "solid-js";
import BankIcon from "~icons/ph/bank";
import CheckIcon from "~icons/ph/check-bold";
import MoneyIcon from "~icons/ph/money";
import TruckIcon from "~icons/ph/truck-bold";

import {
  ApiClient,
  digits,
  failureOfCause,
  money,
  outOfReach,
  RuntimeContext,
  thousands,
} from "@amerik/sdk";
import type { Failure } from "@amerik/sdk";
import { buttonClasses, cx } from "@amerik/ui";

import { Drawer, SaveButton, Segmented } from "../../components/Ui";
import { methodText } from "../../lib/words";

export const nextStep = (order: {
  status: OrderStatus;
  terms: PaymentTerms;
  fulfillment: Fulfillment;
}) =>
  order.status === "paid" ||
  order.status === "ready_to_pack" ||
  (order.status === "new" && order.terms === "cod")
    ? order.fulfillment === "courier"
      ? { step: "send_tu" as const, label: "TU-д өгөх" }
      : { step: "ship" as const, label: "Өгсөн" }
    : order.status === "shipped"
      ? { step: "deliver" as const, label: "Хүргэгдсэн" }
      : undefined;

export type Step = NonNullable<ReturnType<typeof nextStep>>["step"];

export const reachedTu = ({ status }: TuDispatchResult | TuDispatchRefused) =>
  status !== "pending" && status !== "cancelled" && status !== "refused";

const sendToTu = (orderId: OrderId) =>
  ApiClient.use((api) => api.dispatchTuBatch({ orderIds: [orderId] })).pipe(
    Effect.flatMap((results) =>
      Effect.forEach(
        results,
        (result) =>
          Effect.fail(
            result.status === "refused" ? result.reason : new TuDeliveryUnavailable(),
          ).pipe(Effect.when(Effect.succeed(!reachedTu(result)))),
        { discard: true },
      ),
    ),
  );

const advance = (orderId: OrderId, step: Step) =>
  Match.value(step).pipe(
    Match.when("send_tu", () => sendToTu(orderId)),
    Match.when("ship", () => ApiClient.use((api) => api.markShipped({ orderId }))),
    Match.when("deliver", () => ApiClient.use((api) => api.markDelivered({ orderId }))),
    Match.exhaustive,
  );

const HOLD_SECONDS = 5;

export const createHeldSteps = () => {
  const runtime = useContext(RuntimeContext);
  const [held, setHeld] = createStore<Record<OrderId, number>>({});
  const [running, setRunning] = createOptimisticStore<Record<OrderId, boolean>>({});
  const [failures, setFailures] = createStore<Record<OrderId, Failure>>({});
  const timers = new Map<OrderId, ReturnType<typeof setInterval>>();

  const release = (orderId: OrderId) => {
    clearInterval(timers.get(orderId));
    timers.delete(orderId);
    setHeld((draft) => {
      delete draft[orderId];
    });
  };

  const forgetFailure = (orderId: OrderId) => {
    setFailures((draft) => {
      delete draft[orderId];
    });
  };

  const take = action(async function* take(
    orderId: OrderId,
    step: Step,
    reload: () => Promise<void>,
  ) {
    setRunning((draft) => {
      draft[orderId] = true;
    });

    const exit = await runtime.runPromiseExit(advance(orderId, step));
    yield;

    setFailures((draft) => {
      const _updated = Exit.isFailure(exit)
        ? (draft[orderId] = failureOfCause(exit.cause))
        : delete draft[orderId];
    });

    const shouldReload = Exit.isSuccess(exit) || !outOfReach(exit.cause);
    yield shouldReload ? reload() : undefined;
  });

  const hold = (orderId: OrderId, step: Step, reload: () => Promise<void>) => {
    forgetFailure(orderId);
    setHeld((draft) => {
      draft[orderId] = HOLD_SECONDS;
    });

    timers.set(
      orderId,
      setInterval(() => {
        const left = (held[orderId] ?? 1) - 1;

        const _tick =
          left > 0
            ? setHeld((draft) => {
                draft[orderId] = left;
              })
            : (release(orderId), void take(orderId, step, reload));
      }, 1000),
    );
  };

  return {
    secondsLeft: (orderId: OrderId) => held[orderId],
    running: (orderId: OrderId) => running[orderId] === true,
    failure: (orderId: OrderId) => failures[orderId],
    forgetFailure,
    hold,
    release,
  };
};

export const HeldSteps = createContext<ReturnType<typeof createHeldSteps>>();

export function StepButton(props: {
  order: Pick<OrderSummary, "id" | "status" | "terms" | "fulfillment">;
  reload: () => Promise<void>;
  locked: boolean;
  size?: "sm";
  wide?: boolean;
}) {
  const { hold, release, running, secondsLeft } = useContext(HeldSteps);

  return (
    <Show when={nextStep(props.order)}>
      {(next) => (
        <Show
          when={secondsLeft(props.order.id)}
          fallback={
            <button
              type="button"
              disabled={props.locked || running(props.order.id)}
              class={cx(
                buttonClasses({ variant: "primary", size: props.size, wide: props.wide }),
                "relative z-[1]",
              )}
              onClick={() => hold(props.order.id, next().step, props.reload)}
            >
              <Show when={next().step !== "deliver"} fallback={<CheckIcon class="size-4" />}>
                <TruckIcon class="size-4" />
              </Show>
              {next().label}
            </button>
          }
        >
          {(left) => (
            <button
              type="button"
              class={cx(
                buttonClasses({ size: props.size, wide: props.wide }),
                "num relative z-[1] overflow-hidden",
              )}
              onClick={() => release(props.order.id)}
            >
              Болих {left()}
              <span
                class="absolute bottom-0 left-0 h-[4px] bg-hi transition-[width] duration-1000 linear"
                style={{ width: `${((left() - 1) / HOLD_SECONDS) * 100}%` }}
              />
            </button>
          )}
        </Show>
      )}
    </Show>
  );
}

export const payment = (order: Pick<OrderSummary, "status" | "terms" | "balance">) =>
  order.status === "cancelled"
    ? undefined
    : order.balance <= 0
      ? { text: "Төлсөн", tone: "ok" as const }
      : order.terms === "cod"
        ? { text: "Дараа төлнө", tone: "wait" as const }
        : { text: "Төлөөгүй", tone: "owe" as const };

const stages = (order: OrderDetail) => {
  const placed = { label: "Захиалсан", done: true };
  const isPaid = order.paid > 0 && order.balance <= 0;
  const paid = { label: isPaid ? "Төлсөн" : "Төлбөр", done: isPaid };

  const shipped = {
    label: "Илгээсэн",
    done: order.status === "shipped" || order.status === "delivered",
  };

  const delivered = { label: "Хүргэгдсэн", done: order.status === "delivered" };

  return order.terms === "cod"
    ? [placed, shipped, delivered, paid]
    : [placed, paid, shipped, delivered];
};

export function Stepper(props: { order: OrderDetail }) {
  const nextIndex = () => stages(props.order).findIndex((stage) => !stage.done);

  return (
    <ol class="grid grid-flow-col auto-cols-fr px-2 pt-3.5 pb-3">
      <For each={stages(props.order)}>
        {(stage, at) => {
          const place = () => (stage.done ? "done" : at() === nextIndex() ? "next" : "later");

          return (
            <li class="stage" data-at={place()}>
              <span class={cx("stage-dot", stage.done && "sewn")} />
              {stage.label}
            </li>
          );
        }}
      </For>
    </ol>
  );
}

export function PaySheet(props: {
  open: boolean;
  balance: number;
  busy: boolean;
  onClose: () => void;
  failed: Failure | undefined;
  onSave: (amount: number, method: ManualPayment["method"]) => void;
}) {
  const [method, setMethod] = createSignal<ManualPayment["method"]>("cash");
  const [typed, setTyped] = createSignal<string>();
  const amount = () => Number(digits(typed() ?? String(props.balance)));

  return (
    <Drawer open={props.open} title="Мөнгө авсан" onClose={() => props.onClose()}>
      <Segmented
        options={[
          ["cash", methodText.cash, MoneyIcon],
          ["transfer", methodText.transfer, BankIcon],
        ]}
        value={method()}
        onChange={setMethod}
      />
      <label class="block pt-4 pb-5">
        <span class="label mb-1.5 block">Дүн, ₮</span>
        <input
          inputmode="numeric"
          value={thousands(amount())}
          onInput={(event) => setTyped(event.currentTarget.value)}
          class="input num text-[22px] font-bold"
        />
      </label>
      <SaveButton
        failed={props.failed}
        disabled={props.busy || amount() <= 0}
        onClick={() => props.onSave(amount(), method())}
      >
        {money(amount())} бүртгэх
      </SaveButton>
    </Drawer>
  );
}

export function EditSheet(props: {
  open: boolean;
  order: OrderDetail;
  busy: boolean;
  failed: Failure | undefined;
  onClose: () => void;
  onSave: (address: string, notes: string) => void;
}) {
  const [address, setAddress] = createSignal<string>();
  const [notes, setNotes] = createSignal<string>();

  return (
    <Drawer open={props.open} title="Хаяг, тэмдэглэл" onClose={() => props.onClose()}>
      <label class="block pb-3.5">
        <span class="label mb-1.5 block">Хаяг</span>
        <textarea
          rows={3}
          value={address() ?? props.order.address ?? ""}
          onInput={(event) => setAddress(event.currentTarget.value)}
          class="textarea"
        />
      </label>
      <label class="block pb-5">
        <span class="label mb-1.5 block">Тэмдэглэл</span>
        <input
          value={notes() ?? props.order.notes ?? ""}
          onInput={(event) => setNotes(event.currentTarget.value)}
          class="input"
        />
      </label>
      <SaveButton
        failed={props.failed}
        disabled={props.busy}
        onClick={() =>
          props.onSave(address() ?? props.order.address ?? "", notes() ?? props.order.notes ?? "")
        }
      >
        Хадгалах
      </SaveButton>
    </Drawer>
  );
}
