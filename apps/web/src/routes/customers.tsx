import type { CustomerDetail, CustomerId, CustomerSummary } from "@amerik/contracts";
import { ApiClient, dayTitle, money, runEffect } from "@amerik/sdk";
import { cx } from "@amerik/ui";
import * as DateTime from "effect/DateTime";
import { createMemo, createSignal, Errored, isPending, Loading, Show } from "solid-js";
import CaretRightIcon from "~icons/ph/caret-right-bold";
import SearchIcon from "~icons/ph/magnifying-glass";

import { PageHead } from "../components/Shell";
import { ListSkeleton } from "../components/Skeletons";
import { Drawer, Loaded, Pill, Problem, Rows, RowsOrEmpty } from "../components/Ui";
import { phoneText, statusText } from "../lib/words";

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

      <Loaded
        class={cx(
          "lg:max-w-[920px] transition-opacity duration-200",
          isPending(() => customers()) && "opacity-60",
        )}
      >
        <RowsOrEmpty items={customers()} keyOf={(item) => item.id} empty="Харилцагч олдсонгүй">
          {(customer) => (
            <CustomerRow
              customer={customer()}
              now={now()}
              onSelect={() => setSelectedId(customer().id)}
            />
          )}
        </RowsOrEmpty>
      </Loaded>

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
          <b class="text-[15.5px] font-bold">{phoneText(props.customer.phone)}</b>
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
        <div class="num text-[18px] font-bold">{phoneText(props.customer.phone)}</div>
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
          <Rows items={props.customer.orders} keyOf={(order) => order.id}>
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
          </Rows>
        </Show>
      </section>
    </div>
  );
}
