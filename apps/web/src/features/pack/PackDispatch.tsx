import type { OrderId, PackingQueueResponse } from "@amerik/contracts";
import type { JSX } from "@solidjs/web";
import { createSignal, For, Show } from "solid-js";
import CheckIcon from "~icons/ph/check-bold";
import PaperPlaneIcon from "~icons/ph/paper-plane-right-bold";
import WalkIcon from "~icons/ph/person-simple-walk-bold";
import TruckIcon from "~icons/ph/truck-bold";

import { money } from "@amerik/sdk";
import { cx } from "@amerik/ui";

import { phoneText, zoneText } from "../../lib/words";

export type QueueOrder = PackingQueueResponse["orders"][number];

type OrderIds = readonly [OrderId, ...OrderId[]];

export const place = ({ deliveryZone, aimagName }: QueueOrder) =>
  aimagName ?? (deliveryZone === null ? "Ирж авна" : zoneText[deliveryZone]);

const goesByCar = (order: QueueOrder) => order.fulfillment === "courier";

const sendAll = (orders: ReadonlyArray<QueueOrder>, send: (orderIds: OrderIds) => void) => {
  const [first, ...rest] = orders.map((order) => order.id);

  return first === undefined ? undefined : send([first, ...rest]);
};

const toggled = (ids: ReadonlyArray<OrderId>, id: OrderId) =>
  ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id];

export function DispatchStep(props: {
  orders: ReadonlyArray<QueueOrder>;
  busy: boolean;
  onDispatchTu: (orderIds: OrderIds) => void;
  onHandOver: (orderIds: OrderIds) => void;
}) {
  const [held, setHeld] = createSignal<ReadonlyArray<OrderId>>([]);
  const [walked, setWalked] = createSignal<ReadonlyArray<OrderId>>([]);

  const byTu = (order: QueueOrder) => goesByCar(order) && !walked().includes(order.id);
  const tuOrders = () => props.orders.filter(byTu);
  const ownOrders = () => props.orders.filter((order) => !byTu(order));
  const chosen = () => tuOrders().filter((order) => !held().includes(order.id));

  return (
    <div class="flex flex-col gap-3 lg:gap-4">
      <section class="card overflow-hidden" aria-label="TU хүргэлт">
        <header class="pad flex items-center gap-2 pb-3">
          <TruckIcon class="size-[18px] text-ink-2" />
          <h2 class="h-sec flex-1">TU хүргэлт</h2>
          <span class="num text-[14px] font-semibold text-ink-2">{chosen().length} уут</span>
        </header>

        <Show
          when={tuOrders().length > 0}
          fallback={<p class="hair-t px-pad py-4 text-[14px] text-ink-3">TU-д илгээх уут алга.</p>}
        >
          <div class="divide hair-t">
            <For each={tuOrders()} keyed={(order) => order.id}>
              {(order) => {
                const included = () => !held().includes(order().id);

                return (
                  <Bag
                    order={order()}
                    dimmed={!included()}
                    start={
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={included() ? "true" : "false"}
                        aria-label={`#${order().number} TU-д илгээх`}
                        class="tick"
                        data-on={included() ? "" : undefined}
                        onClick={() => setHeld((ids) => toggled(ids, order().id))}
                      >
                        <CheckIcon class="size-3.5" />
                      </button>
                    }
                    end={
                      <button
                        type="button"
                        class="btn btn-line btn-sm"
                        onClick={() => setWalked((ids) => toggled(ids, order().id))}
                      >
                        <WalkIcon class="size-4" />
                        Өөрсдөө
                      </button>
                    }
                  />
                );
              }}
            </For>
          </div>
          <footer class="hair-t pad flex justify-end py-3">
            <button
              type="button"
              disabled={props.busy || chosen().length === 0}
              class="btn btn-primary w-full lg:w-auto"
              onClick={() => sendAll(chosen(), props.onDispatchTu)}
            >
              <PaperPlaneIcon class="size-[17px]" />
              TU руу {chosen().length} илгээх
            </button>
          </footer>
        </Show>
      </section>

      <Show when={ownOrders().length > 0}>
        <section class="card overflow-hidden" aria-label="Өөрсдөө өгөх">
          <header class="pad flex items-center gap-2 pb-3">
            <WalkIcon class="size-[18px] text-ink-2" />
            <h2 class="h-sec flex-1">Өөрсдөө өгөх</h2>
            <span class="num text-[14px] font-semibold text-ink-2">{ownOrders().length} уут</span>
          </header>
          <div class="divide hair-t">
            <For each={ownOrders()} keyed={(order) => order.id}>
              {(order) => (
                <Bag
                  order={order()}
                  end={
                    <Show
                      when={goesByCar(order())}
                      fallback={<span class="text-[13px] text-ink-3">Ирж авна</span>}
                    >
                      <button
                        type="button"
                        class="btn btn-line btn-sm"
                        onClick={() => setWalked((ids) => toggled(ids, order().id))}
                      >
                        <TruckIcon class="size-4" />
                        TU
                      </button>
                    </Show>
                  }
                />
              )}
            </For>
          </div>
          <footer class="hair-t pad flex justify-end py-3">
            <button
              type="button"
              disabled={props.busy}
              class="btn btn-primary w-full lg:w-auto"
              onClick={() => sendAll(ownOrders(), props.onHandOver)}
            >
              <CheckIcon class="size-[17px]" />
              {ownOrders().length} уут авч гарлаа
            </button>
          </footer>
        </section>
      </Show>
    </div>
  );
}

function Bag(props: {
  order: QueueOrder;
  dimmed?: boolean;
  start?: JSX.Element;
  end: JSX.Element;
}) {
  return (
    <div
      class={cx(
        "px-pad flex items-center gap-3 py-3 transition-opacity",
        props.dimmed && "opacity-45",
      )}
    >
      {props.start}
      <a href={`/orders/${props.order.id}`} class="min-w-0 flex-1">
        <div class="num flex items-baseline gap-1.5">
          <b class="text-[15px] font-bold">#{props.order.number}</b>
          <span class="sep text-[13.5px] font-semibold text-ink-2">{place(props.order)}</span>
        </div>
        <div class="num truncate text-[13px] text-ink-3">
          {phoneText(props.order.customerPhone)} · {props.order.address ?? "Хаяггүй"}
        </div>
        <Show when={props.order.balance > 0}>
          <div class="num text-[13px] font-semibold text-warn">
            {money(props.order.balance)} төлөөгүй
          </div>
        </Show>
      </a>
      {props.end}
    </div>
  );
}
