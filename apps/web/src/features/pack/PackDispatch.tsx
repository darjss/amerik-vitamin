import type { OrderId, PackingQueueResponse } from "@amerik/contracts";
import { createSignal, For, Show } from "solid-js";
import CheckIcon from "~icons/ph/check-bold";
import HandCoinsIcon from "~icons/ph/hand-coins-bold";
import PackageIcon from "~icons/ph/package-bold";
import PaperPlaneIcon from "~icons/ph/paper-plane-right-bold";
import TruckIcon from "~icons/ph/truck-bold";

import { money, phone } from "@amerik/sdk";

import { cx } from "../../lib/styles";
import { Pill } from "../../components/Ui";

export type QueueOrder = PackingQueueResponse["orders"][number];

export const isTuEligible = (order: QueueOrder) => order.terms === "prepay" && order.balance <= 0;

export const isCourierOrder = (order: QueueOrder) => order.terms === "cod" || !isTuEligible(order);

const displayPhone = (raw: string | null) => (raw === null ? "Утасгүй" : phone(raw));

export function DispatchStep(props: {
  orders: ReadonlyArray<QueueOrder>;
  busy: boolean;
  onDispatchTu: (orderIds: readonly [OrderId, ...OrderId[]]) => void;
  onHandoffCourier: (orderIds: readonly [OrderId, ...OrderId[]]) => void;
}) {
  const [heldTu, setHeldTu] = createSignal<ReadonlyArray<OrderId>>([]);

  const tuOrders = () => props.orders.filter(isTuEligible);
  const courierOrders = () => props.orders.filter(isCourierOrder);
  const chosenTu = () => tuOrders().filter((order) => !heldTu().includes(order.id));

  const courierCash = () =>
    courierOrders().reduce((sum, order) => sum + Math.max(order.balance, 0), 0);

  const zoneSummary = () => {
    const counts = new Map<string, number>();

    for (const order of chosenTu()) {
      const zone = order.deliveryZone ?? order.aimagName ?? "УБ";
      counts.set(zone, (counts.get(zone) ?? 0) + 1);
    }

    return [...counts.entries()];
  };

  const toggleHold = (orderId: OrderId) =>
    setHeldTu((current) =>
      current.includes(orderId) ? current.filter((id) => id !== orderId) : [...current, orderId],
    );

  const sendTu = () => {
    const ids = chosenTu().map((order) => order.id);
    const [first, ...rest] = ids;

    return first === undefined ? undefined : props.onDispatchTu([first, ...rest]);
  };

  const sendCourier = () => {
    const ids = courierOrders().map((order) => order.id);
    const [first, ...rest] = ids;

    return first === undefined ? undefined : props.onHandoffCourier([first, ...rest]);
  };

  return (
    <div class="flex flex-col gap-3 lg:gap-4">
      <section class="card overflow-hidden" aria-label="TU багц">
        <header class="pad pb-3">
          <div class="flex items-center gap-2">
            <TruckIcon class="size-[18px] text-ink-2" />
            <h2 class="h-sec flex-1">TU багц</h2>
            <Pill tone="ok">Урьдчилж төлсөн · 0₮</Pill>
          </div>
          <p class="mt-0.5 text-[13px] text-ink-3">
            Зөвхөн урьдчилж төлсөн захиалга · жолооч мөнгө авахгүй (getMoney: 0)
          </p>
          <Show when={chosenTu().length > 0}>
            <div class="num mt-2 flex flex-wrap items-center gap-2">
              <span class="text-[20px] font-bold tracking-tight">{chosenTu().length} уут</span>
              <For each={zoneSummary()}>
                {([zone, count]) => (
                  <span class="pill">
                    {zone}: {count}
                  </span>
                )}
              </For>
            </div>
          </Show>
        </header>

        <Show
          when={tuOrders().length > 0}
          fallback={<p class="hair-t px-pad py-4 text-[14px] text-ink-3">TU-д илгээх уут алга.</p>}
        >
          <div class="divide hair-t">
            <For each={tuOrders()} keyed={(order) => order.id}>
              {(order) => {
                const included = () => !heldTu().includes(order().id);

                return (
                  <div
                    class={cx(
                      "px-pad flex items-center gap-3 py-3 transition-opacity",
                      !included() && "opacity-45",
                    )}
                  >
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={included() ? "true" : "false"}
                      class="tick"
                      data-on={included() ? "" : undefined}
                      onClick={() => toggleHold(order().id)}
                    >
                      <CheckIcon class="size-3.5" />
                    </button>
                    <a href={`/orders/${order().id}`} class="min-w-0 flex-1">
                      <div class="num flex items-baseline gap-1.5">
                        <b class="text-[15px] font-bold">#{order().number}</b>
                        <span class="sep text-[13.5px] font-semibold text-ink-2">
                          {order().deliveryZone ?? order().aimagName ?? "УБ"}
                        </span>
                      </div>
                      <div class="num truncate text-[13px] text-ink-3">
                        {displayPhone(order().customerPhone)}
                      </div>
                    </a>
                    <span class="num text-[14px] font-semibold text-ok">0₮</span>
                  </div>
                );
              }}
            </For>
          </div>
          <footer class="hair-t pad flex justify-end py-3">
            <button
              type="button"
              disabled={props.busy || chosenTu().length === 0}
              class="btn btn-primary w-full lg:w-auto"
              onClick={sendTu}
            >
              <PaperPlaneIcon class="size-[17px]" />
              TU руу {chosenTu().length} илгээх
            </button>
          </footer>
        </Show>
      </section>

      <section class="card overflow-hidden" aria-label="Курьер бэлнээр">
        <header class="pad pb-3">
          <div class="flex items-center gap-2">
            <HandCoinsIcon class="size-[18px] text-ink-2" />
            <h2 class="h-sec flex-1">Курьер · бэлнээр</h2>
            <Pill tone="accent">COD ONLY</Pill>
          </div>
          <p class="mt-0.5 text-[13px] text-ink-3">
            Зөвхөн манай курьерт өгнө — TU руу хэзээ ч илгээхгүй
          </p>
          <Show when={courierOrders().length > 0}>
            <div class="num mt-2 text-[20px] font-bold tracking-tight text-bad">
              {money(courierCash())} цуглуулна
            </div>
          </Show>
        </header>

        <Show
          when={courierOrders().length > 0}
          fallback={<p class="hair-t px-pad py-4 text-[14px] text-ink-3">Курьерт өгөх уут алга.</p>}
        >
          <div class="divide hair-t">
            <For each={courierOrders()} keyed={(order) => order.id}>
              {(order) => (
                <a
                  href={`/orders/${order().id}`}
                  class="px-pad flex items-center gap-3 py-3 hover:bg-sunk/50"
                >
                  <div class="min-w-0 flex-1">
                    <div class="num flex items-baseline gap-1.5">
                      <b class="text-[15px] font-bold">#{order().number}</b>
                      <span class="sep text-[13px] text-ink-2">
                        {displayPhone(order().customerPhone)}
                      </span>
                    </div>
                    <div class="truncate text-[13px] text-ink-3">
                      {order().address ?? "Хаяггүй"}
                    </div>
                  </div>
                  <span class="num text-[15px] font-bold text-bad">
                    {money(Math.max(order().balance, 0))}
                  </span>
                </a>
              )}
            </For>
          </div>
          <footer class="hair-t pad flex justify-end py-3">
            <button
              type="button"
              disabled={props.busy || courierOrders().length === 0}
              class="btn btn-primary w-full lg:w-auto"
              onClick={sendCourier}
            >
              <PackageIcon class="size-[17px]" />
              Курьерт өгсөн ({courierOrders().length})
            </button>
          </footer>
        </Show>
      </section>
    </div>
  );
}
