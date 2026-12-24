import type { CustomerDetail, CustomerId, CustomerSummary } from "@amerik/contracts";
import { ApiClient, dayTitle, money, phone, runEffect } from "@amerik/sdk";
import * as DateTime from "effect/DateTime";
import { createMemo, createSignal, Errored, For, isPending, Loading, Show } from "solid-js";
import CaretRightIcon from "~icons/ph/caret-right-bold";
import SearchIcon from "~icons/ph/magnifying-glass";

import { PageHead } from "../components/Shell";
import { ListSkeleton } from "../components/Skeletons";
import { Drawer, EmptyState, Pill, Problem } from "../components/Ui";
import { cx } from "../lib/styles";
import { statusText } from "../lib/words";

export default function CustomersPage() {
  const [query, setQuery] = createSignal("");
  const [selectedId, setSelectedId] = createSignal<CustomerId>();

  const customers = createMemo(() => {
    const q = query().trim();

    return runEffect(
      ApiClient.use((api) =>
        api.listCustomers({ query: q.length > 0 ? q : undefined, limit: 100 }),
      ),
    );
  });

  const now = createMemo(() => runEffect(DateTime.nowAsDate));

  return (
    <div>
      <PageHead title="Харилцагч">
        <div class="mt-2 lg:mt-4">
          <label class="field max-w-xl">
            <SearchIcon class="size-4 flex-none text-ink-3" />
            <input
              type="search"
              placeholder="Утас эсвэл нэрээр хайх"
              value={query()}
              onInput={(event) => setQuery(event.currentTarget.value)}
            />
          </label>
        </div>
      </PageHead>

      <Errored fallback={(error) => <Problem error={error()} />}>
        <Loading fallback={<ListSkeleton />}>
          <div
            class={cx(
              "enter lg:max-w-[920px] transition-opacity duration-200",
              isPending(() => customers()) && "opacity-60",
            )}
          >
            <Show
              when={customers().length > 0}
              fallback={
                <div class="card">
                  <EmptyState title="Харилцагч олдсонгүй" />
                </div>
              }
            >
              <div class="card divide overflow-hidden">
                <For each={customers()} keyed={(item) => item.id}>
                  {(customer) => (
                    <CustomerRow
                      customer={customer()}
                      now={now()}
                      onSelect={() => setSelectedId(customer().id)}
                    />
                  )}
                </For>
              </div>
            </Show>
          </div>
        </Loading>
      </Errored>

      <CustomerDrawer
        customerId={selectedId()}
        now={now()}
        onClose={() => setSelectedId(undefined)}
      />
    </div>
  );
}

function CustomerRow(props: { customer: CustomerSummary; now: Date; onSelect: () => void }) {
  return (
    <button
      type="button"
      onClick={() => props.onSelect()}
      class="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-sunk/40"
    >
      <div class="min-w-0 flex-1">
        <div class="num flex flex-wrap items-baseline gap-2">
          <b class="text-[15.5px] font-bold">
            <Show when={props.customer.phone} fallback="Утасгүй">
              {(digits) => <>{phone(digits())}</>}
            </Show>
          </b>
          <Show when={props.customer.name}>
            {(name) => <span class="text-[14px] font-medium text-ink-2">{name()}</span>}
          </Show>
        </div>
        <div class="mt-0.5 truncate text-[13px] text-ink-3">
          {props.customer.address ?? "Хаяггүй"}
          <Show when={props.customer.lastOrderAt}>
            {(last) => <> · {dayTitle(last(), props.now)}</>}
          </Show>
        </div>
      </div>
      <div class="num flex-none text-right">
        <div class="text-[15px] font-bold">{money(props.customer.totalSpent)}</div>
        <div class="text-[12.5px] text-ink-3">{props.customer.orderCount} захиалга</div>
      </div>
      <CaretRightIcon class="size-4 flex-none text-ink-3" />
    </button>
  );
}

function CustomerDrawer(props: {
  customerId: CustomerId | undefined;
  now: Date;
  onClose: () => void;
}) {
  const detail = createMemo(() => {
    const id = props.customerId;

    return id === undefined
      ? undefined
      : runEffect(ApiClient.use((api) => api.getCustomer({ customerId: id })));
  });

  return (
    <Drawer open={props.customerId !== undefined} title="Харилцагчийн түүх" onClose={props.onClose}>
      <Errored fallback={(error, retry) => <Problem error={error()} retry={retry} />}>
        <Loading fallback={<ListSkeleton />}>
          <Show when={detail()} keyed>
            {(customer) => <CustomerHistory customer={customer} now={props.now} />}
          </Show>
        </Loading>
      </Errored>
    </Drawer>
  );
}

function CustomerHistory(props: { customer: CustomerDetail; now: Date }) {
  return (
    <div class="grid gap-4 pb-4">
      <div class="card pad grid gap-1">
        <div class="num text-[18px] font-bold">
          <Show when={props.customer.phone} fallback="Утасгүй">
            {(digits) => <>{phone(digits())}</>}
          </Show>
        </div>
        <Show when={props.customer.name}>
          {(name) => <div class="text-[14.5px] text-ink">{name()}</div>}
        </Show>
        <div class="text-[13.5px] text-ink-2">{props.customer.address ?? "Хаяггүй"}</div>
        <div class="num mt-2 flex gap-4 text-[13.5px]">
          <span>
            <b>{props.customer.orderCount}</b> захиалга
          </span>
          <span>
            Нийт <b>{money(props.customer.totalSpent)}</b>
          </span>
        </div>
      </div>

      <section>
        <h3 class="label mb-1.5 px-1">Захиалгууд</h3>
        <Show
          when={props.customer.orders.length > 0}
          fallback={<p class="px-1 text-[13.5px] text-ink-3">Захиалга алга</p>}
        >
          <div class="card divide overflow-hidden">
            <For each={props.customer.orders} keyed={(order) => order.id}>
              {(order) => (
                <a
                  href={`/orders/${order().id}`}
                  class="flex items-center gap-3 px-4 py-3 hover:bg-sunk/40"
                >
                  <div class="min-w-0 flex-1">
                    <div class="num flex items-center gap-2">
                      <b class="text-[15px] font-bold">#{order().number}</b>
                      <Pill tone={order().status === "cancelled" ? "neutral" : "ok"}>
                        {statusText[order().status]}
                      </Pill>
                    </div>
                    <div class="num text-[12.5px] text-ink-3">
                      {dayTitle(order().createdAt, props.now)}
                    </div>
                  </div>
                  <b class="num text-[15px] font-bold">{money(order().total)}</b>
                  <CaretRightIcon class="size-4 text-ink-3" />
                </a>
              )}
            </For>
          </div>
        </Show>
      </section>
    </div>
  );
}
