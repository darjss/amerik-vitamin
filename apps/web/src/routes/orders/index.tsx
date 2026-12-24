import { OrderNumber } from "@amerik/contracts";
import type { KhanCreditSummary, ListOrders, OrderCounts, OrderSummary } from "@amerik/contracts";
import { useSearchParams } from "@solidjs/router";
import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import {
  createMemo,
  createSignal,
  Errored,
  For,
  isPending,
  Loading,
  refresh,
  Show,
  useContext,
} from "solid-js";
import BagIcon from "~icons/ph/bag";
import BankIcon from "~icons/ph/bank-bold";
import LinkIcon from "~icons/ph/link-bold";
import SearchIcon from "~icons/ph/magnifying-glass";
import PlusIcon from "~icons/ph/plus-bold";
import WarningIcon from "~icons/ph/warning-circle-fill";

import {
  ApiClient,
  clock,
  createWrite,
  daysBetween,
  dayTitle,
  money,
  phone,
  runEffect,
} from "@amerik/sdk";

import { KeepPlace } from "../../components/KeepPlace";
import { Tile } from "../../components/Photos";
import { PageHead, useIsOwner } from "../../components/Shell";
import { ListSkeleton } from "../../components/Skeletons";
import { Drawer, EmptyState, Failed, Pill, Problem, Tag } from "../../components/Ui";
import { HeldSteps, nextStep, payment, StepButton } from "../../features/orders/OrdersView";
import { LoadMore } from "../../features/products/ProductBrowse";
import { preloadWith, Reads } from "../../lib/reads";
import { cx } from "../../lib/styles";
import { sourceIcon } from "../../lib/icons";
import { sourceText, statusText } from "../../lib/words";

const ORDERS_PER_LOAD = 50;

const views = [
  { key: "to_ship", label: "Илгээх", count: "toShip", input: { queue: "to_ship" } },
  {
    key: "awaiting",
    label: "Төлбөр хүлээж",
    count: "awaitingPayment",
    input: { queue: "awaiting_payment" },
  },
  { key: "shipped", label: "Замд", count: "shipped", input: { status: "shipped" } },
  { key: "all", label: "Бүгд", count: undefined, input: {} },
  {
    key: "delivered",
    label: statusText.delivered,
    count: undefined,
    input: { status: "delivered" },
  },
  {
    key: "cancelled",
    label: statusText.cancelled,
    count: undefined,
    input: { status: "cancelled" },
  },
  { key: "khan", label: "Холбогдоогүй", count: undefined, input: { queue: "awaiting_payment" } },
] satisfies ReadonlyArray<{
  key: string;
  label: string;
  count: keyof OrderCounts | undefined;
  input: ListOrders;
}>;

const searchOf = (query: string): ListOrders | undefined => {
  const digits = query.replaceAll(/\s/gu, "");

  return /^\d{5}$/u.test(digits)
    ? Option.getOrUndefined(
        Option.map(Schema.decodeUnknownOption(OrderNumber)(Number(digits)), (number) => ({
          number,
        })),
      )
    : /^\d{3,8}$/u.test(digits)
      ? { phone: digits }
      : undefined;
};

const viewOf = (key: string | undefined) => views.find((view) => view.key === key) ?? views[0];

type ListParams = { q?: string; view?: string; shown?: string };

const filterOf = ({ q, view, shown }: ListParams) => ({
  ...(searchOf(q ?? "") ?? viewOf(view).input),
  limit: Math.min(5000, Math.max(ORDERS_PER_LOAD, Math.trunc(Number(shown)) || 0)),
});

export const route = {
  preload: preloadWith((reads, { location }) => {
    reads.orders.preload(filterOf(Object.fromEntries(new URLSearchParams(location.search))));
    reads.orderCounts.preload();
    reads.khanCredits.preload();
  }),
};

const waitingDays = (
  order: Pick<OrderSummary, "status" | "terms" | "fulfillment" | "createdAt">,
  now: Date,
) => {
  const days = daysBetween(order.createdAt, now);

  const step = nextStep(order)?.step;

  return step !== undefined && step !== "deliver" && days >= 2 ? days : undefined;
};

export default function Orders() {
  const [params, setParams] = useSearchParams<ListParams>();
  const view = () => viewOf(params.view);
  const isKhan = () => view().key === "khan";
  const input = createMemo(() => filterOf(params));

  const reads = useContext(Reads);
  const orders = reads.orders.createRead(() => [input()]);
  const counts = reads.orderCounts.createRead(() => []);
  const khanCredits = reads.khanCredits.createRead(() => []);

  const now = createMemo(() => runEffect(DateTime.nowAsDate));

  const reload = async () => {
    await Promise.all([refresh(orders), refresh(counts), refresh(khanCredits)]);
  };

  const days = () => {
    const today = now();

    return Object.entries(Arr.groupBy(orders(), (order) => dayTitle(order.createdAt, today)));
  };

  return (
    <div>
      <PageHead
        title="Захиалга"
        art="tote"
        action={
          <a href="/orders/new" class="btn btn-primary btn-sm">
            <PlusIcon class="size-4" />
            Шинэ
          </a>
        }
      >
        <div class="mt-2 space-y-2 lg:mt-4">
          <label class="field max-w-xl">
            <SearchIcon class="size-4 flex-none text-ink-3" />
            <input
              type="search"
              inputmode="numeric"
              placeholder="Утас эсвэл дугаар"
              value={params.q ?? ""}
              onInput={(event) =>
                setParams(
                  { q: event.currentTarget.value || undefined, shown: undefined },
                  { replace: true },
                )
              }
            />
          </label>
          <div class="stabs" role="tablist" aria-label="Захиалгын шүүлтүүр">
            <For each={views}>
              {(candidate) => (
                <a
                  href={candidate.key === "to_ship" ? "/orders" : `/orders?view=${candidate.key}`}
                  role="tab"
                  aria-selected={view().key === candidate.key ? "true" : "false"}
                >
                  {candidate.label}
                  <Loading fallback={null}>
                    <Show
                      when={candidate.key === "khan"}
                      fallback={
                        <Show when={candidate.count && counts()[candidate.count]}>
                          {(num) => <span class="n">{num()}</span>}
                        </Show>
                      }
                    >
                      <Show when={khanCredits().length > 0}>
                        <span class="n text-warn">{khanCredits().length}</span>
                      </Show>
                    </Show>
                  </Loading>
                </a>
              )}
            </For>
          </div>
        </div>
      </PageHead>

      <Errored fallback={(error) => <Problem error={error()} />}>
        <Loading fallback={<ListSkeleton />}>
          <div
            class={cx(
              "enter lg:max-w-[920px] transition-opacity duration-200",
              isPending(() => orders()) && params.shown === undefined && "opacity-60",
            )}
          >
            <Show
              when={isKhan()}
              fallback={
                <>
                  <Show when={khanCredits().length > 0 && view().key === "to_ship"}>
                    <a
                      href="/orders?view=khan"
                      class="card pad mb-3 flex items-center gap-3 bg-warn-soft/50 hover:bg-warn-soft"
                    >
                      <BankIcon class="size-5 flex-none text-warn" />
                      <span class="num flex-1 text-[14px] font-semibold text-ink">
                        {khanCredits().length} холбогдоогүй Хаан SMS байна
                      </span>
                      <span class="text-[13.5px] font-semibold text-accent-text">Харах</span>
                    </a>
                  </Show>

                  <Show
                    when={orders().length > 0}
                    fallback={
                      <div class="card">
                        <EmptyState title="Захиалга алга" />
                      </div>
                    }
                  >
                    <For each={days()} keyed={([title]) => title}>
                      {(day) => (
                        <section class="mb-4">
                          <h2 class="label mb-1.5 flex items-baseline px-1">
                            <span>{day()[0]}</span>
                            <span class="num ml-auto">{day()[1].length}</span>
                          </h2>
                          <div class="card divide overflow-hidden">
                            <For each={day()[1]} keyed={(order) => order.id}>
                              {(order) => (
                                <Row
                                  order={order()}
                                  now={now()}
                                  locked={reads.orders.isOld(orders())}
                                  reload={reload}
                                />
                              )}
                            </For>
                          </div>
                        </section>
                      )}
                    </For>
                    <KeepPlace />
                    <LoadMore
                      shown={orders().length}
                      total={orders().length < input().limit ? orders().length : Infinity}
                      onMore={(shown) =>
                        setParams({ shown: String(shown + ORDERS_PER_LOAD) }, { replace: true })
                      }
                    />
                  </Show>
                </>
              }
            >
              <KhanPanel
                credits={khanCredits()}
                orders={orders()}
                locked={reads.orders.isOld(orders()) || reads.khanCredits.isOld(khanCredits())}
                onAssigned={reload}
              />
            </Show>
          </div>
        </Loading>
      </Errored>
    </div>
  );
}

function KhanPanel(props: {
  credits: ReadonlyArray<KhanCreditSummary>;
  orders: ReadonlyArray<OrderSummary>;
  locked: boolean;
  onAssigned: () => Promise<void>;
}) {
  const isOwner = useIsOwner();
  const [matching, setMatching] = createSignal<KhanCreditSummary>();
  const { write, busy, failed, setFailed } = createWrite();

  return (
    <>
      <Show
        when={props.credits.length > 0}
        fallback={
          <div class="card">
            <EmptyState
              title="Холбогдоогүй Хаан SMS алга"
              note="Бүх ирсэн шилжүүлэг захиалгатай холбогдсон байна."
            />
          </div>
        }
      >
        <div class="card divide overflow-hidden">
          <For each={props.credits} keyed={(credit) => credit.id}>
            {(credit) => (
              <div class="pad flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <div class="min-w-0 flex-1">
                  <div class="num flex flex-wrap items-center gap-2">
                    <b class="text-[18px] font-bold text-ok">{money(credit().amount)}</b>
                    <span class="pill">{credit().account}</span>
                    <span class="text-[13px] text-ink-3">
                      {clock.format(credit().happenedAt)} (ирсэн:{" "}
                      {clock.format(credit().receivedAt)})
                    </span>
                  </div>
                  <div class="mt-0.5 text-[14px] font-medium text-ink">
                    {credit().senderName ?? "Нэргүй илгээгч"}
                  </div>
                  <div class="truncate text-[13px] text-ink-2">{credit().description}</div>
                </div>
                <Show when={isOwner()}>
                  <button
                    type="button"
                    class="btn btn-primary btn-sm flex-none"
                    onClick={() => {
                      setFailed(undefined);
                      setMatching(credit());
                    }}
                  >
                    <LinkIcon class="size-4" />
                    Захиалгатай холбох
                  </button>
                </Show>
              </div>
            )}
          </For>
        </div>
      </Show>

      <Drawer
        open={matching() !== undefined}
        title={matching() ? `${money(matching()?.amount ?? 0)} холбох` : ""}
        prompt={matching()?.description}
        onClose={() => setMatching(undefined)}
      >
        <Failed failure={failed()} />
        <Show
          when={props.orders.length > 0}
          fallback={
            <p class="py-4 text-center text-[14px] text-ink-2">Төлбөр хүлээж буй захиалга алга.</p>
          }
        >
          <div class="card divide max-h-[50dvh] overflow-y-auto">
            <For each={props.orders} keyed={(order) => order.id}>
              {(order) => (
                <button
                  type="button"
                  disabled={busy() || props.locked}
                  class="px-pad flex w-full items-center gap-3 py-3 text-left hover:bg-sunk/60"
                  onClick={() => {
                    const credit = matching();
                    const orderId = order().id;

                    return credit === undefined
                      ? undefined
                      : void write(
                          ApiClient.use((api) =>
                            api.assignKhanCredit({ creditId: credit.id, orderId }),
                          ),
                          () => {
                            setMatching(undefined);
                            void props.onAssigned();
                          },
                        );
                  }}
                >
                  <div class="min-w-0 flex-1">
                    <div class="num flex items-baseline gap-1.5">
                      <b class="text-[15px] font-bold">#{order().number}</b>
                      <span class="sep text-[13.5px] text-ink-2">
                        <Show when={order().customerPhone} fallback="Утасгүй">
                          {(digits) => <>{phone(digits())}</>}
                        </Show>
                      </span>
                    </div>
                    <div class="truncate text-[13px] text-ink-3">
                      {order().address ?? "Хаяггүй"}
                    </div>
                  </div>
                  <span class="num text-[14.5px] font-bold text-ink">
                    {money(order().balance > 0 ? order().balance : order().total)}
                  </span>
                </button>
              )}
            </For>
          </div>
        </Show>
      </Drawer>
    </>
  );
}

function Row(props: {
  order: OrderSummary;
  now: Date;
  locked: boolean;
  reload: () => Promise<void>;
}) {
  const { failure, secondsLeft } = useContext(HeldSteps);
  const held = () => secondsLeft(props.order.id);

  return (
    <div class="relative px-4 py-3 transition-colors hover:bg-sunk/40">
      <a
        href={`/orders/${props.order.id}`}
        aria-label={`#${props.order.number}`}
        class="absolute inset-0"
      />
      <div class="num flex items-baseline gap-2">
        <b class="text-[15.5px] font-bold">
          <Show when={props.order.customerPhone} fallback="Утасгүй">
            {(digits) => <>{phone(digits())}</>}
          </Show>
        </b>
        <span class="text-[13px] text-ink-3">#{props.order.number}</span>
        <span class="text-[13px] text-ink-3">{clock.format(props.order.createdAt)}</span>
        <Show when={waitingDays(props.order, props.now)}>
          {(days) => <span class="text-[13px] font-semibold text-warn">{days()} хоног</span>}
        </Show>
        <b class="ml-auto text-[15.5px] font-bold">{money(props.order.total)}</b>
      </div>

      <Show
        when={held()}
        fallback={
          <div class="mt-1 flex items-center gap-1.5 text-[13.5px] text-ink-2">
            <Tag icon={sourceIcon[props.order.source]}>{sourceText[props.order.source]}</Tag>
            <Show when={props.order.fulfillment === "pickup"}>
              <Tag icon={BagIcon}>Ирж авах</Tag>
            </Show>
            <Show when={payment(props.order)}>
              {(paid) => (
                <>
                  <Pill tone={paid().tone}>{paid().text}</Pill>
                </>
              )}
            </Show>
            <span class="min-w-0 truncate">{props.order.address ?? "Хаяггүй"}</span>
          </div>
        }
      >
        {(left) => (
          <div class="mt-1 text-[13.5px] font-semibold text-ink">
            {left()} секундын дараа {nextStep(props.order)?.label}
          </div>
        )}
      </Show>

      <Show when={props.order.notes}>
        {(notes) => (
          <div class="note mt-2">
            <WarningIcon class="mt-0.5 size-4 flex-none" />
            <span class="min-w-0 truncate">{notes()}</span>
          </div>
        )}
      </Show>

      <Failed failure={failure(props.order.id)} start />

      <div class="mt-2.5 flex items-end gap-2.5">
        <div class="flex min-w-0 flex-1 flex-wrap gap-2">
          <For each={props.order.lines} keyed={(line) => line.productId}>
            {(line) => (
              <Tile
                product={line()}
                size={48}
                quantity={line().quantity}
                ring="card"
                still
                framed
              />
            )}
          </For>
          <For each={props.order.unlinkedLines}>
            {(line) => (
              <span class="clamp-2 w-full text-[13px] text-ink-2">
                {line.quantity} × {line.name}
              </span>
            )}
          </For>
        </div>
        <Show
          when={nextStep(props.order)}
          fallback={
            <Show when={props.order.status === "delivered" || props.order.status === "cancelled"}>
              <span class="text-[13px] whitespace-nowrap text-ink-3">
                {statusText[props.order.status]}
              </span>
            </Show>
          }
        >
          <StepButton order={props.order} locked={props.locked} reload={props.reload} size="sm" />
        </Show>
      </div>
    </div>
  );
}
