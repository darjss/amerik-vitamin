import type { OrderId, ProductId } from "@amerik/contracts";
import * as DateTime from "effect/DateTime";
import {
  createEffect,
  createMemo,
  createSignal,
  createStore,
  Errored,
  For,
  Loading,
  refresh,
  Show,
  useContext,
} from "solid-js";
import ArrowRightIcon from "~icons/ph/arrow-right-bold";
import MessageIcon from "~icons/ph/chat-text-bold";
import CheckIcon from "~icons/ph/check-bold";
import ShoppingBagIcon from "~icons/ph/shopping-bag-open-bold";
import WarningIcon from "~icons/ph/warning-circle-fill";

import { TuDeliveryUnavailable } from "@amerik/contracts";
import { ApiClient, createWrite, failureOf, money, phone, runEffect } from "@amerik/sdk";
import { ProgressBar, Tab, TabList, Tabs } from "@amerik/ui";

import { Tile } from "../components/Photos";
import { PageHead } from "../components/Shell";
import { ListSkeleton } from "../components/Skeletons";
import { EmptyState, Failed, Pill, Problem } from "../components/Ui";
import { reachedTu } from "../features/orders/OrdersView";
import { DispatchStep } from "../features/pack/PackDispatch";
import type { QueueOrder } from "../features/pack/PackDispatch";
import { groupShelf, PackTicks, shelfProgress } from "../features/pack/ticks";
import type { QueueLine, ShelfEntry } from "../features/pack/ticks";
import { preloadWith, Reads } from "../lib/reads";
import { cx } from "../lib/styles";

export const route = { preload: preloadWith((reads) => reads.packingQueue.preload()) };

type Step = "pick" | "bag" | "send";

const QUIET_BEFORE_RELOAD_MS = 1500;

const UB_ZONE = "Asia/Ulaanbaatar";

const isBaggingStatus = (order: QueueOrder) => order.status === "new" || order.status === "paid";

const isReadyStatus = (order: QueueOrder) => order.status === "ready_to_pack";

const displayPhone = (raw: string | null) => (raw === null ? "Утасгүй" : phone(raw));

const productImage = (line: QueueLine) => ({
  image: line.images[0] ?? null,
  name: line.nameMn || line.name,
  brand: line.name,
  count: line.count,
});

const tuDidNotAnswer = failureOf(new TuDeliveryUnavailable());

const cutoffText = (now: Date, hour: number, minute: number) => {
  const parts = DateTime.toParts(DateTime.makeZonedUnsafe(now, { timeZone: UB_ZONE }));
  const left = hour * 60 + minute - (parts.hour * 60 + parts.minute);
  const label = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;

  return left <= 0
    ? `TU ${label} өнгөрсөн`
    : `TU ${label} · ${Math.floor(left / 60) > 0 ? `${Math.floor(left / 60)}ц ` : ""}${left % 60}м`;
};

export default function PackPage() {
  const ticks = useContext(PackTicks);

  const reads = useContext(Reads);
  const queue = reads.packingQueue.createRead(() => []);
  const now = createMemo(() => runEffect(DateTime.nowAsDate));
  const [step, setStep] = createSignal<Step>("pick");
  const { write, busy, failed, setFailed } = createWrite({ source: queue });

  const locked = () => busy() || reads.packingQueue.isOld(queue());
  const [readying, setReadying] = createSignal<OrderId>();

  createEffect(
    () => ticks.landed(),
    (landed) => {
      const reload = landed ? setTimeout(() => refresh(queue), QUIET_BEFORE_RELOAD_MS) : undefined;

      return () => clearTimeout(reload);
    },
    { defer: true },
  );

  const [moved, setMoved] = createStore<Partial<Record<OrderId, "ready_to_pack" | "shipped">>>({});

  const move = (status: "ready_to_pack" | "shipped", orderIds: ReadonlyArray<OrderId>) => {
    setMoved((draft) => {
      for (const orderId of orderIds) draft[orderId] = status;
    });
  };

  const orders = createMemo(() =>
    queue().orders.map((order) => ({ ...order, status: moved[order.id] ?? order.status })),
  );

  const toPack = () => orders().filter(isBaggingStatus);
  const readyOrders = () => orders().filter(isReadyStatus);
  const shelf = createMemo(() => groupShelf(toPack()));
  const unpickedCount = () => shelf().filter((entry) => !shelfProgress(entry, ticks).done).length;

  return (
    <div>
      <PageHead
        title="Савлах"
        art="box"
        sub={
          <span class="num">
            {toPack().length} савлах
            <span class="sep">{readyOrders().length} илгээхэд бэлэн</span>
            <span class="sep">
              {cutoffText(now(), queue().config.cutoffHourUb, queue().config.cutoffMinuteUb)}
            </span>
          </span>
        }
      >
        <div class="mt-2 lg:mt-4">
          <Tabs value={step()} onChange={setStep}>
            <TabList label="Савлах алхам">
              <Tab value="pick">
                1 · Авах
                <span class="seg-n num">{unpickedCount()}</span>
              </Tab>
              <Tab value="bag">
                2 · Уутлах
                <span class="seg-n num">{toPack().length}</span>
              </Tab>
              <Tab value="send">
                3 · Илгээх
                <span class="seg-n num">{readyOrders().length}</span>
              </Tab>
            </TabList>
          </Tabs>
        </div>
      </PageHead>

      <Errored fallback={(error) => <Problem error={error()} />}>
        <Loading fallback={<ListSkeleton />}>
          <div class="enter lg:max-w-[900px]">
            <Failed failure={failed()} />
            <Show when={step() === "pick"}>
              <ShelfStep
                rows={shelf()}
                orderCount={toPack().length}
                busy={locked()}
                onShortage={({ orderId, productId, needed, stock }) => {
                  const shortageQty = Math.max(1, needed - Math.max(stock ?? 0, 0));

                  void write(
                    ApiClient.use((api) =>
                      api.flagPackingShortage({ orderId, productId, shortageQty }),
                    ),
                    () => setFailed(undefined),
                  );
                }}
                onNext={() => setStep("bag")}
              />
            </Show>

            <Show when={step() === "bag"}>
              <BagStep
                orders={toPack()}
                busy={locked()}
                readying={busy() ? readying() : undefined}
                onReady={(orderId) => {
                  setReadying(orderId);
                  void write(
                    ApiClient.use((api) => api.markOrderReadyToPack({ orderId })),
                    () => move("ready_to_pack", [orderId]),
                  );
                }}
                onNext={() => setStep("send")}
              />
            </Show>

            <Show when={step() === "send"}>
              <DispatchStep
                orders={readyOrders()}
                busy={locked()}
                onDispatchTu={(orderIds) =>
                  void write(
                    ApiClient.use((api) => api.dispatchTuBatch({ orderIds })),
                    (results) => {
                      const sent = results.filter(reachedTu);

                      move(
                        "shipped",
                        sent.map(({ orderId }) => orderId),
                      );
                      setFailed(sent.length < results.length ? tuDidNotAnswer : undefined);
                    },
                  )
                }
                onHandOver={(orderIds) =>
                  void write(
                    ApiClient.use((api) => api.handoffToCourier({ orderIds })),
                    () => move("shipped", orderIds),
                  )
                }
              />
            </Show>
          </div>
        </Loading>
      </Errored>
    </div>
  );
}

function ShelfStep(props: {
  rows: ReadonlyArray<ShelfEntry>;
  orderCount: number;
  busy: boolean;
  onShortage: (entry: ShelfEntry) => void;
  onNext: () => void;
}) {
  const [confirmingShortage, setConfirmingShortage] = createSignal<ProductId>();
  const ticks = useContext(PackTicks);

  const pickedUnits = () =>
    props.rows.reduce((sum, entry) => sum + shelfProgress(entry, ticks).picked, 0);

  const totalUnits = () => props.rows.reduce((sum, entry) => sum + entry.needed, 0);
  const full = () => totalUnits() > 0 && pickedUnits() >= totalUnits();

  return (
    <Show
      when={props.rows.length > 0}
      fallback={
        <div class="card">
          <EmptyState
            title="Савлах бараа алга"
            note="Төлсөн болон дараа төлөх захиалга энд өөрөө гарна."
          >
            <button type="button" class="btn btn-quiet btn-sm mt-2" onClick={() => props.onNext()}>
              Илгээх рүү
              <ArrowRightIcon class="size-4" />
            </button>
          </EmptyState>
        </div>
      }
    >
      <div class="card overflow-hidden">
        <div class="pad pb-3">
          <div class="flex items-baseline justify-between gap-2">
            <span class="text-[15px] font-bold">
              <span class="num">
                {pickedUnits()} / {totalUnits()}
              </span>{" "}
              ш авсан
            </span>
            <span class="num text-[13px] text-ink-3">
              {props.rows.length} төрөл · {props.orderCount} захиалга
            </span>
          </div>
          <ProgressBar
            value={pickedUnits()}
            max={totalUnits() || 1}
            aria-label="Авсан явц"
            class="mt-2.5"
          />
        </div>

        <div class="divide hair-t">
          <For each={props.rows} keyed={(entry) => entry.productId}>
            {(entry) => {
              const progress = createMemo(() => shelfProgress(entry(), ticks));
              const done = () => progress().done;

              const short = () => {
                const available = entry().stock;

                return available !== null && available < entry().needed;
              };

              const arming = () => confirmingShortage() === entry().productId;

              return (
                <div class="px-pad py-3">
                  <div class="flex items-center gap-3">
                    <Tile product={productImage(entry())} size={68} done={done()} framed still />
                    <div class={cx("min-w-0 flex-1", done() && "opacity-55")}>
                      <div class="clamp-2 text-[15px] leading-snug font-semibold">
                        {entry().nameMn || entry().name}
                      </div>
                      <div class="num mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-ink-3">
                        <span>{entry().count} ш</span>
                        <Show when={short()}>
                          <span class="font-bold text-bad">
                            {Math.max(entry().stock ?? 0, 0)}/{entry().needed} дутуу
                          </span>
                        </Show>
                        <Show when={progress().shortageFlagged}>
                          <Pill tone="owe">Мэдэгдсэн</Pill>
                        </Show>
                      </div>
                      <div class="num mt-1 truncate text-[12.5px] font-semibold text-ink-2">
                        {entry()
                          .lines.map(({ number }) => `#${number}`)
                          .join("  ")}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={progress().saving}
                      role="checkbox"
                      aria-checked={done() ? "true" : "false"}
                      class="pickbtn"
                      data-on={done() ? "" : undefined}
                      onClick={() =>
                        void ticks.save(
                          progress().lines.map(({ line, bagged }) => ({
                            orderId: line.orderId,
                            productId: line.productId,
                            pickedQty: done() ? 0 : line.quantity,
                            bagged,
                          })),
                        )
                      }
                    >
                      <Show when={done()} fallback={<span class="num">×{entry().needed}</span>}>
                        <CheckIcon class="size-6" />
                      </Show>
                    </button>
                  </div>

                  <Failed failure={progress().failure} start />

                  <Show when={short() && !progress().shortageFlagged}>
                    <div class="mt-2.5 flex items-center gap-2">
                      <Show
                        when={arming()}
                        fallback={
                          <button
                            type="button"
                            class="btn btn-line btn-sm text-bad"
                            onClick={() => setConfirmingShortage(entry().productId)}
                          >
                            <WarningIcon class="size-4" />
                            Тавиур дээр алга
                          </button>
                        }
                      >
                        <button
                          type="button"
                          disabled={props.busy}
                          class="btn btn-bad btn-sm"
                          onClick={() => {
                            props.onShortage(entry());
                            setConfirmingShortage(undefined);
                          }}
                        >
                          Тийм, эзэнд мэдэгдэх
                        </button>
                        <button
                          type="button"
                          class="btn btn-ghost btn-sm"
                          onClick={() => setConfirmingShortage(undefined)}
                        >
                          Болих
                        </button>
                      </Show>
                    </div>
                  </Show>
                </div>
              );
            }}
          </For>
        </div>
      </div>

      <div class="dock flex items-center gap-3">
        <div class="min-w-0 flex-1 text-[13.5px] leading-tight">
          <div class="font-semibold">
            {full() ? "Бүгдийг авсан" : `${totalUnits() - pickedUnits()} ш үлдсэн`}
          </div>
          <div class="text-ink-3">Дараа нь захиалга бүрээр уутална</div>
        </div>
        <button
          type="button"
          class={cx("btn", full() ? "btn-primary" : "btn-quiet")}
          onClick={() => props.onNext()}
        >
          2 · Уутлах
          <ArrowRightIcon class="size-4" />
        </button>
      </div>
    </Show>
  );
}

function BagStep(props: {
  orders: ReadonlyArray<QueueOrder>;
  busy: boolean;
  readying: OrderId | undefined;
  onReady: (orderId: OrderId) => void;
  onNext: () => void;
}) {
  const ticks = useContext(PackTicks);

  return (
    <Show
      when={props.orders.length > 0}
      fallback={
        <div class="card">
          <EmptyState title="Бүх захиалга ууталсан" note="Одоо TU руу илгээнэ үү.">
            <button
              type="button"
              class="btn btn-primary btn-sm mt-2"
              onClick={() => props.onNext()}
            >
              <ShoppingBagIcon class="size-4" />3 · Илгээх
              <ArrowRightIcon class="size-4" />
            </button>
          </EmptyState>
        </div>
      }
    >
      <p class="mb-2.5 px-1 text-[13.5px] text-ink-2">
        Савыг уутанд хийх бүрт зураг дээр дар. Бүх мөр хадгалагдана (Postgres).
      </p>
      <div class="flex flex-col gap-3 lg:grid lg:grid-cols-2 lg:items-start">
        <For each={props.orders} keyed={(order) => order.id}>
          {(order) => {
            const states = createMemo(() => order().lines.map(ticks.line));
            const baggedCount = () => states().filter((line) => line.bagged).length;
            const saving = () => states().some((line) => line.saving);
            const hasLegacyBlocker = () => order().unresolvedLegacyLines.length > 0;

            const allBagged = () =>
              order().lines.length > 0 && baggedCount() === order().lines.length;

            const pieces = () => order().lines.reduce((sum, line) => sum + line.quantity, 0);

            return (
              <article class="bag">
                <header class="px-pad pt-[var(--pad)]">
                  <div class="flex items-center gap-2">
                    <a
                      href={`/orders/${order().id}`}
                      class="num text-[16px] font-bold text-ink hover:underline"
                    >
                      #{order().number}
                    </a>
                    <span class="sep text-[13.5px] font-semibold text-ink-2">
                      {order().deliveryZone ?? order().aimagName ?? "УБ"}
                    </span>
                    <span class="ml-auto">
                      <Show when={order().balance > 0} fallback={<Pill tone="ok">Төлсөн</Pill>}>
                        <Pill tone="wait">{money(order().balance)} үлдсэн</Pill>
                      </Show>
                    </span>
                  </div>
                  <div class="num mt-0.5 text-[13.5px] text-ink-2">
                    {displayPhone(order().customerPhone)}
                    <span class="sep font-semibold text-ink">{money(order().total)}</span>
                  </div>
                </header>

                <Show when={order().notes}>
                  {(notes) => (
                    <div class="note mx-[var(--pad)] mt-2.5">
                      <MessageIcon class="mt-0.5 size-4 flex-none" />
                      <span>{notes()}</span>
                    </div>
                  )}
                </Show>

                <Show when={hasLegacyBlocker()}>
                  <div class="mx-[var(--pad)] mt-2.5 flex items-start gap-2 rounded-[var(--radius)] bg-bad-soft px-3 py-2 text-[13px] font-semibold text-bad">
                    <WarningIcon class="mt-0.5 size-4 flex-none" />
                    <span>
                      Шийдэгдээгүй хуучин мөр ({order().unresolvedLegacyLines.length}) — эзэн
                      холбосны дараа уутлана.
                    </span>
                  </div>
                </Show>

                <div class="px-pad flex flex-wrap gap-x-3 gap-y-2 py-2.5">
                  <For each={order().lines} keyed={(line) => line.productId}>
                    {(line) => {
                      const state = createMemo(() => ticks.line(line()));

                      return (
                        <button
                          type="button"
                          disabled={state().saving || props.readying === order().id}
                          aria-pressed={state().bagged ? "true" : "false"}
                          class="flex w-[96px] flex-col items-center gap-1 text-center transition-transform duration-100 active:scale-[0.96]"
                          onClick={() =>
                            void ticks.save([
                              {
                                orderId: line().orderId,
                                productId: line().productId,
                                pickedQty: state().bagged ? state().pickedQty : line().quantity,
                                bagged: !state().bagged,
                              },
                            ])
                          }
                        >
                          <Tile
                            product={productImage(line())}
                            size={88}
                            quantity={line().quantity}
                            done={state().bagged}
                            framed
                            still
                          />
                          <span class="clamp-2 text-[12px] leading-tight text-ink-2">
                            {(line().nameMn || line().name).split(",")[0]}
                          </span>
                        </button>
                      );
                    }}
                  </For>
                </div>

                <Failed failure={states().find((line) => line.failure !== undefined)?.failure} />

                <footer class="hair-t px-pad flex items-center gap-2 pt-2 pb-1.5">
                  <span class="num text-[13.5px] font-semibold text-ink-2">
                    {baggedCount()}/{order().lines.length} уутанд · {pieces()} ш
                  </span>
                  <button
                    type="button"
                    disabled={props.busy || saving() || !allBagged() || hasLegacyBlocker()}
                    class={cx("btn btn-sm ml-auto", allBagged() ? "btn-primary" : "btn-quiet")}
                    onClick={() => props.onReady(order().id)}
                  >
                    <CheckIcon class="size-4" />
                    Уут бэлэн
                  </button>
                </footer>
              </article>
            );
          }}
        </For>
      </div>
    </Show>
  );
}
