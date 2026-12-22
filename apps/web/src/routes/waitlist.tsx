import { stockLevel } from "@amerik/contracts";
import type { WaitlistFilter } from "@amerik/contracts";
import { ApiClient, clock, dayTitle, runEffect } from "@amerik/sdk";
import * as DateTime from "effect/DateTime";
import { createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";
import CaretRightIcon from "~icons/ph/caret-right-bold";

import { PageHead } from "../components/Shell";
import { ListSkeleton } from "../components/Skeletons";
import { EmptyState, Pill, Problem } from "../components/Ui";
import { stockText, stockTone } from "../features/products/ProductsView";

const filters: ReadonlyArray<{ key: WaitlistFilter; label: string }> = [
  { key: "active", label: "Идэвхтэй" },
  { key: "notified", label: "Мэдэгдсэн" },
  { key: "all", label: "Бүгд" },
];

export default function WaitlistPage() {
  const [filter, setFilter] = createSignal<WaitlistFilter>("active");

  const rows = createMemo(() => {
    const current = filter();

    return runEffect(ApiClient.use((api) => api.listRestockWaitlist({ filter: current })));
  });

  const now = createMemo(() => runEffect(DateTime.nowAsDate));

  return (
    <div>
      <PageHead title="Хүлээлэг">
        <div class="stabs mt-2 lg:mt-4" role="tablist" aria-label="Хүлээлгийн шүүлтүүр">
          <For each={filters}>
            {(item) => (
              <button
                type="button"
                role="tab"
                aria-selected={filter() === item.key ? "true" : "false"}
                onClick={() => setFilter(item.key)}
              >
                {item.label}
              </button>
            )}
          </For>
        </div>
      </PageHead>

      <Errored fallback={(error) => <Problem error={error()} />}>
        <Loading fallback={<ListSkeleton />}>
          <div class="enter lg:max-w-[920px]">
            <Show
              when={rows().length > 0}
              fallback={
                <div class="card">
                  <EmptyState title="Хүлээлгийн бүртгэл алга" />
                </div>
              }
            >
              <div class="card divide overflow-hidden">
                <For each={rows()} keyed={(item) => item.id}>
                  {(row) => (
                    <a
                      href={`/products/${row().productId}`}
                      class="flex items-center gap-3 px-4 py-3 hover:bg-sunk/40"
                    >
                      <div class="min-w-0 flex-1">
                        <div class="flex flex-wrap items-center gap-2">
                          <span class="truncate text-[15px] font-semibold">
                            {row().brandName} · {row().productNameMn}
                          </span>
                          <Pill tone={stockTone[stockLevel(row().stock)]}>
                            {stockText(row().stock)}
                          </Pill>
                        </div>
                        <div class="num mt-0.5 flex flex-wrap items-center gap-2 text-[13px] text-ink-2">
                          <span class="pill">
                            {row().channel === "wesend_sms" ? "SMS" : "Messenger"}
                          </span>
                          <span>{row().contact}</span>
                          <span class="text-ink-3">
                            Бүртгэсэн: {dayTitle(row().createdAt, now())}{" "}
                            {clock.format(row().createdAt)}
                          </span>
                          <Show when={row().notifiedAt}>
                            {(notified) => (
                              <span class="text-ok">
                                Мэдэгдсэн: {dayTitle(notified(), now())} {clock.format(notified())}
                              </span>
                            )}
                          </Show>
                        </div>
                      </div>
                      <CaretRightIcon class="size-4 flex-none text-ink-3" />
                    </a>
                  )}
                </For>
              </div>
            </Show>
          </div>
        </Loading>
      </Errored>
    </div>
  );
}
