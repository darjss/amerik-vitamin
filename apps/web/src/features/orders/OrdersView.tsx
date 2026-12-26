import { TuDeliveryUnavailable } from "@amerik/contracts";
import type {
  EditOrder,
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
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import {
  action,
  createContext,
  createOptimisticStore,
  createSignal,
  createStore,
  For,
  onSettled,
  Show,
  untrack,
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

import { Drawer, Failed, SaveButton, Segmented } from "../../components/Ui";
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
    Effect.provideService(FetchHttpClient.RequestInit, { keepalive: true }),
  );

const HOLD_SECONDS = 5;

export const createHeldSteps = () => {
  const runtime = useContext(RuntimeContext);
  const [held, setHeld] = createStore<Record<OrderId, number>>({});
  const [running, setRunning] = createOptimisticStore<Record<OrderId, boolean>>({});
  const [failures, setFailures] = createStore<Record<OrderId, Failure>>({});

  const waiting = new Map<
    OrderId,
    { readonly timer: ReturnType<typeof setInterval>; readonly run: () => void }
  >();

  const release = (orderId: OrderId) => {
    clearInterval(waiting.get(orderId)?.timer);
    waiting.delete(orderId);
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

    const run = () => {
      release(orderId);
      void take(orderId, step, reload);
    };

    waiting.set(orderId, {
      run,
      timer: setInterval(() => {
        const left = (held[orderId] ?? 1) - 1;

        const _tick =
          left > 0
            ? setHeld((draft) => {
                draft[orderId] = left;
              })
            : run();
      }, 1000),
    });
  };

  onSettled(() => {
    const runAll = () => {
      for (const { run } of waiting.values()) run();
    };

    const onHide = () => (document.visibilityState === "hidden" ? runAll() : undefined);
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", runAll);

    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", runAll);
    };
  });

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

export const refundDue = (order: Pick<OrderSummary, "status" | "paid" | "balance">) =>
  order.status === "cancelled" ? order.paid : Math.max(0, -order.balance);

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

type MoneyProps = {
  amount: number;
  method: ManualPayment["method"];
  max?: number;
  label: string;
  busy: boolean;
  failed: Failure | undefined;
  onSave: (amount: number, method: ManualPayment["method"]) => void;
};

export function MoneySheet(
  props: MoneyProps & { open: boolean; title: string; onClose: () => void },
) {
  return (
    <Drawer open={props.open} title={props.title} onClose={() => props.onClose()}>
      <Show when={props.open}>
        <MoneyBody {...props} />
      </Show>
    </Drawer>
  );
}

function MoneyBody(props: MoneyProps) {
  const [method, setMethod] = createSignal(untrack(() => props.method));
  const [typed, setTyped] = createSignal<string>();
  const amount = () => Number(digits(typed() ?? String(props.amount)));
  const tooMuch = () => props.max !== undefined && amount() > props.max;

  return (
    <>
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
        disabled={props.busy || amount() <= 0 || tooMuch()}
        onClick={() => props.onSave(amount(), method())}
      >
        {tooMuch() ? `Хамгийн ихдээ ${money(props.max ?? 0)}` : `${money(amount())} ${props.label}`}
      </SaveButton>
    </>
  );
}

export function CancelSheet(props: {
  open: boolean;
  busy: boolean;
  failed: Failure | undefined;
  onClose: () => void;
  onCancel: () => void;
}) {
  return (
    <Drawer open={props.open} title="Захиалга цуцлах уу?" onClose={props.onClose}>
      <p class="pb-4 text-[14px] text-ink-2">
        Цуцалсан захиалгыг буцааж сэргээх боломжгүй. Төлсөн мөнгийг өөрөө буцааж өгнө.
      </p>
      <Failed failure={props.failed} />
      <div class="flex gap-2.5">
        <button type="button" onClick={() => props.onClose()} class={buttonClasses({ wide: true })}>
          Үгүй
        </button>
        <button
          type="button"
          disabled={props.busy}
          onClick={() => props.onCancel()}
          class={buttonClasses({ variant: "danger", wide: true })}
        >
          Цуцлах
        </button>
      </div>
    </Drawer>
  );
}

type EditProps = {
  order: OrderDetail;
  busy: boolean;
  failed: Failure | undefined;
  onSave: (change: Pick<EditOrder, "phone" | "address" | "notes">) => void;
};

export function EditSheet(props: EditProps & { open: boolean; onClose: () => void }) {
  return (
    <Drawer open={props.open} title="Утас, хаяг, тэмдэглэл" onClose={() => props.onClose()}>
      <Show when={props.open}>
        <EditBody {...props} />
      </Show>
    </Drawer>
  );
}

function EditBody(props: EditProps) {
  const saved = untrack(() => props.order);
  const [phone, setPhone] = createSignal(saved.customerPhone ?? "");
  const [address, setAddress] = createSignal(saved.address ?? "");
  const [notes, setNotes] = createSignal(saved.notes ?? "");
  const newPhone = () => (phone() === (saved.customerPhone ?? "") ? undefined : phone());
  const phoneFits = () => newPhone() === undefined || phone().length === 8;

  return (
    <>
      <label class="block pb-3.5">
        <span class="label mb-1.5 block">Утас</span>
        <input
          inputmode="numeric"
          autocomplete="off"
          value={phone()}
          onInput={(event) => setPhone(digits(event.currentTarget.value).slice(-8))}
          class="input num"
        />
      </label>
      <label class="block pb-3.5">
        <span class="label mb-1.5 block">Хаяг</span>
        <textarea
          rows={3}
          value={address()}
          onInput={(event) => setAddress(event.currentTarget.value)}
          class="textarea"
        />
      </label>
      <label class="block pb-5">
        <span class="label mb-1.5 block">Тэмдэглэл</span>
        <input
          value={notes()}
          onInput={(event) => setNotes(event.currentTarget.value)}
          class="input"
        />
      </label>
      <SaveButton
        failed={props.failed}
        disabled={props.busy || !phoneFits()}
        onClick={() =>
          props.onSave({ phone: newPhone(), address: address().trim(), notes: notes().trim() })
        }
      >
        {phoneFits() ? "Хадгалах" : "Утасны дугаар 8 оронтой"}
      </SaveButton>
    </>
  );
}
