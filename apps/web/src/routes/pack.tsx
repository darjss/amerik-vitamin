import type { OrderId, PackingQueueResponse, ProductId } from "@amerik/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import {
  createEffect,
  createMemo,
  createSignal,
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

import { ApiClient, createWrite, money, phone, runEffect } from "@amerik/sdk";
import { ProgressBar, Tab, TabList, Tabs } from "@amerik/ui";

import { Tile } from "../components/Photos";
import { PageHead } from "../components/Shell";
import { ListSkeleton } from "../components/Skeletons";
import { EmptyState, Failed, Pill, Problem } from "../components/Ui";
import { DispatchStep, isTuEligible } from "../features/pack/PackDispatch";
import type { QueueOrder } from "../features/pack/PackDispatch";
import { PackTicks } from "../features/pack/ticks";
import type { PackLine } from "../features/pack/ticks";
import { cx } from "../lib/styles";

type Step = "pick" | "bag" | "send";

type PackOrder = Omit<QueueOrder, "lines"> & { readonly lines: ReadonlyArray<PackLine> };

const QUIET_BEFORE_RELOAD_MS = 1500;

const UB_ZONE = "Asia/Ulaanbaatar";

const isBaggingStatus = (order: QueueOrder) => order.status === "new" || order.status === "paid";

const isReadyStatus = (order: QueueOrder) => order.status === "ready_to_pack";

const displayPhone = (raw: string | null) => (raw === null ? "Утасгүй" : phone(raw));

const productImage = (line: PackLine) => ({
  image: line.images[0] ?? null,
  name: line.nameMn || line.name,
  brand: line.name,
  count: line.count,
});

const cutoffText = (now: Date, hour: number, minute: number) => {
  const parts = DateTime.toParts(DateTime.makeZonedUnsafe(now, { timeZone: UB_ZONE }));
  const left = hour * 60 + minute - (parts.hour * 60 + parts.minute);
  const label = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;

  return left <= 0
    ? `TU ${label} өнгөрсөн`
    : `TU ${label} · ${Math.floor(left / 60) > 0 ? `${Math.floor(left / 60)}ц ` : ""}${left % 60}м`;
};

type ShelfEntry = {
  readonly productId: ProductId;
  readonly name: string;
  readonly nameMn: string;
  readonly count: number;
  readonly image: string | null;
  readonly stock: number | null;
  readonly needed: number;
  readonly picked: number;
  readonly shortageFlagged: boolean;
  readonly saving: boolean;
  readonly failure: string | undefined;
  readonly orders: ReadonlyArray<{
    readonly orderId: OrderId;
    readonly number: number;
    readonly quantity: number;
    readonly pickedQty: number;
    readonly bagged: boolean;
  }>;
};

const aggregateShelf = (orders: ReadonlyArray<PackOrder>): ReadonlyArray<ShelfEntry> => {
  const map = new Map<
    ProductId,
    {
      productId: ProductId;
      name: string;
      nameMn: string;
      count: number;
      image: string | null;
      stock: number | null;
      needed: number;
      picked: number;
      shortageFlagged: boolean;
      saving: boolean;
      failure: string | undefined;
      orders: Array<{
        orderId: OrderId;
        number: number;
        quantity: number;
        pickedQty: number;
        bagged: boolean;
      }>;
    }
  >();

  for (const order of orders) {
    for (const line of order.lines) {
      const existing = map.get(line.productId);
      const picked = Math.min(line.pickedQty, line.quantity);

      const nextOrder = {
        orderId: order.id,
        number: order.number,
        quantity: line.quantity,
        pickedQty: line.pickedQty,
        bagged: line.bagged,
      };

      const _set = existing
        ? (() => {
            existing.needed += line.quantity;
            existing.picked += picked;
            existing.shortageFlagged = existing.shortageFlagged || line.shortageFlagged;
            existing.saving = existing.saving || line.saving;
            existing.failure = existing.failure ?? line.failure;
            existing.orders.push(nextOrder);
          })()
        : map.set(line.productId, {
            productId: line.productId,
            name: line.name,
            nameMn: line.nameMn,
            count: line.count,
            image: line.images[0] ?? null,
            stock: line.stock,
            needed: line.quantity,
            picked,
            shortageFlagged: line.shortageFlagged,
            saving: line.saving,
            failure: line.failure,
            orders: [nextOrder],
          });
    }
  }

  return [...map.values()].sort((a, b) => a.nameMn.localeCompare(b.nameMn));
};

export default function PackPage() {
  const ticks = useContext(PackTicks);

  const queue = createMemo<PackingQueueResponse>((shown) =>
    runEffect(
      ApiClient.use((api) => api.listPackingQueue()).pipe(
        Effect.catchTag("RpcClientError", (error) =>
          shown === undefined ? Effect.fail(error) : Effect.succeed(shown),
        ),
      ),
    ),
  );

  const now = createMemo(() => runEffect(DateTime.nowAsDate));
  const [step, setStep] = createSignal<Step>("pick");
  const { write, busy, failed, setFailed } = createWrite({ source: queue });

  const [readying, setReadying] = createSignal<OrderId>();

  createEffect(
    () => ticks.landed(),
    (landed) => {
      const reload = landed ? setTimeout(() => refresh(queue), QUIET_BEFORE_RELOAD_MS) : undefined;

      return () => clearTimeout(reload);
    },
    { defer: true },
  );

  const toPack = createMemo(() =>
    queue()
      .orders.filter(isBaggingStatus)
      .map((order) => ({ ...order, lines: order.lines.map(ticks.line) })),
  );

  const readyOrders = () => queue().orders.filter(isReadyStatus);
  const shelf = createMemo(() => aggregateShelf(toPack()));
  const unpickedCount = () => shelf().filter((entry) => entry.picked < entry.needed).length;

  return (
    <div>
      <PageHead
        title="Савлах"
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
                busy={busy()}
                onPick={(entry) =>
                  ticks.tick(
                    entry.orders.map((ord) => ({
                      orderId: ord.orderId,
                      productId: entry.productId,
                      pickedQty: entry.picked >= entry.needed ? 0 : ord.quantity,
                      bagged: ord.bagged,
                    })),
                  )
                }
                onShortage={(entry) => {
                  const first = entry.orders[0];
                  const shortageQty = Math.max(1, entry.needed - Math.max(entry.stock ?? 0, 0));

                  return first === undefined
                    ? undefined
                    : void write(
                        ApiClient.use((api) =>
                          api.flagPackingShortage({
                            orderId: first.orderId,
                            productId: entry.productId,
                            shortageQty,
                          }),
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
                busy={busy()}
                readying={busy() ? readying() : undefined}
                onToggleLine={(line) =>
                  ticks.tick([
                    {
                      orderId: line.orderId,
                      productId: line.productId,
                      pickedQty: line.bagged ? line.pickedQty : line.quantity,
                      bagged: !line.bagged,
                    },
                  ])
                }
                onReady={(orderId) => {
                  setReadying(orderId);
                  void write(
                    ApiClient.use((api) => api.markOrderReadyToPack({ orderId })),
                    () => setFailed(undefined),
                  );
                }}
                onNext={() => setStep("send")}
              />
            </Show>

            <Show when={step() === "send"}>
              <DispatchStep
                orders={readyOrders()}
                busy={busy()}
                onDispatchTu={(orderIds) =>
                  void write(
                    ApiClient.use((api) => api.dispatchTuBatch({ orderIds })),
                    () => setFailed(undefined),
                  )
                }
                onHandoffCourier={(orderIds) =>
                  void write(
                    ApiClient.use((api) => api.handoffToCourier({ orderIds })),
                    () => setFailed(undefined),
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
  onPick: (entry: ShelfEntry) => void;
  onShortage: (entry: ShelfEntry) => void;
  onNext: () => void;
}) {
  const [confirmingShortage, setConfirmingShortage] = createSignal<ProductId>();
  const pickedUnits = () => props.rows.reduce((sum, entry) => sum + entry.picked, 0);
  const totalUnits = () => props.rows.reduce((sum, entry) => sum + entry.needed, 0);
  const full = () => totalUnits() > 0 && pickedUnits() >= totalUnits();

  return (
    <Show
      when={props.rows.length > 0}
      fallback={
        <div class="card">
          <EmptyState
            title="Савлах бараа алга"
            note="Төлбөр батлагдсан болон COD захиалга энд автоматаар гарна."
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
              const done = () => entry().picked >= entry().needed;

              const short = () => {
                const available = entry().stock;

                return available !== null && available < entry().needed;
              };

              const arming = () => confirmingShortage() === entry().productId;

              return (
                <div class="px-pad py-3">
                  <div class="flex items-center gap-3">
                    <Tile
                      product={{
                        image: entry().image,
                        name: entry().nameMn || entry().name,
                        brand: entry().name,
                        count: entry().count,
                      }}
                      size={68}
                      done={done()}
                      framed
                      still
                    />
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
                        <Show when={entry().shortageFlagged}>
                          <Pill tone="owe">Мэдэгдсэн</Pill>
                        </Show>
                      </div>
                      <div class="num mt-1 truncate text-[12.5px] font-semibold text-ink-2">
                        {entry()
                          .orders.map((ord) => `#${ord.number}`)
                          .join("  ")}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={entry().saving}
                      role="checkbox"
                      aria-checked={done() ? "true" : "false"}
                      class="pickbtn"
                      data-on={done() ? "" : undefined}
                      onClick={() => props.onPick(entry())}
                    >
                      <Show when={done()} fallback={<span class="num">×{entry().needed}</span>}>
                        <CheckIcon class="size-6" />
                      </Show>
                    </button>
                  </div>

                  <Failed text={entry().failure} />

                  <Show when={short() && !entry().shortageFlagged}>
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
  orders: ReadonlyArray<PackOrder>;
  busy: boolean;
  readying: OrderId | undefined;
  onToggleLine: (line: PackLine) => void;
  onReady: (orderId: OrderId) => void;
  onNext: () => void;
}) {
  return (
    <Show
      when={props.orders.length > 0}
      fallback={
        <div class="card">
          <EmptyState title="Бүх захиалга ууталсан" note="TU багц ба курьерийн уутаа илгээнэ үү.">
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
            const baggedCount = () => order().lines.filter((line) => line.bagged).length;
            const saving = () => order().lines.some((line) => line.saving);
            const hasLegacyBlocker = () => order().unresolvedLegacyLines.length > 0;

            const allBagged = () =>
              order().lines.length > 0 && baggedCount() === order().lines.length;

            const pieces = () => order().lines.reduce((sum, line) => sum + line.quantity, 0);

            return (
              <article class="card overflow-hidden">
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
                      <Show
                        when={isTuEligible(order())}
                        fallback={<Pill tone="accent">Курьер · бэлнээр</Pill>}
                      >
                        <Pill tone="ok">ТУ · төлсөн</Pill>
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

                <div class="px-pad flex flex-wrap gap-3 py-3">
                  <For each={order().lines} keyed={(line) => line.productId}>
                    {(line) => (
                      <button
                        type="button"
                        disabled={line().saving || props.readying === order().id}
                        aria-pressed={line().bagged ? "true" : "false"}
                        class="flex w-[96px] flex-col items-center gap-1 text-center transition-transform duration-100 active:scale-[0.96]"
                        onClick={() => props.onToggleLine(line())}
                      >
                        <Tile
                          product={productImage(line())}
                          size={88}
                          quantity={line().quantity}
                          done={line().bagged}
                          framed
                          still
                        />
                        <span class="clamp-2 text-[12px] leading-tight text-ink-2">
                          {(line().nameMn || line().name).split(",")[0]}
                        </span>
                      </button>
                    )}
                  </For>
                </div>

                <Failed text={order().lines.find((line) => line.failure !== undefined)?.failure} />

                <footer class="hair-t px-pad flex items-center gap-2 py-2.5">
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
