import type { Batch } from "@amerik/contracts";
import { createMemo, Errored, For, Loading, Show } from "solid-js";
import CaretRightIcon from "~icons/ph/caret-right-bold";

import { ApiClient } from "../../api/client";
import { runEffect } from "../../api/solid-effect";
import { dayRange } from "../../format";
import { Tile } from "../../photos";
import { PageHead } from "../../shell";
import { ListSkeleton } from "../../skeletons";
import { cx } from "../../styles";
import { EmptyState, Problem } from "../../ui";

const groups = [
  { title: "Тоолох", open: true },
  { title: "Тоолсон", open: false },
];

export default function Arrivals() {
  const batches = createMemo(() => runEffect(ApiClient.use((api) => api.listBatches())));

  return (
    <div>
      <PageHead title="Ачаа" sub="Amazon-оос захиалсан өдрөөр" />

      <Errored fallback={(error) => <Problem error={error()} />}>
        <Loading fallback={<ListSkeleton />}>
          <div class="enter lg:max-w-[760px]">
            <Show
              when={batches().length > 0}
              fallback={
                <div class="card">
                  <EmptyState title="Ачаа алга" />
                </div>
              }
            >
              <For each={groups}>
                {(group) => {
                  const shown = () => batches().filter((batch) => batch.open > 0 === group.open);

                  return (
                    <Show when={shown().length > 0}>
                      <section class="mb-4">
                        <h2 class="label mb-1.5 flex items-baseline px-1">
                          <span>{group.title}</span>
                          <span class="num ml-auto">{shown().length}</span>
                        </h2>
                        <div class="card divide overflow-hidden">
                          <For each={shown()} keyed={(batch) => batch.from}>
                            {(batch) => <Row batch={batch()} />}
                          </For>
                        </div>
                      </section>
                    </Show>
                  );
                }}
              </For>
            </Show>
          </div>
        </Loading>
      </Errored>
    </div>
  );
}

function Row(props: { batch: Batch }) {
  return (
    <a
      href={`/arrivals/${props.batch.from}`}
      class="block px-4 py-3.5 transition-colors hover:bg-sunk/40"
    >
      <div class="flex items-baseline gap-2">
        <b class="num text-[16px] font-bold">{dayRange(props.batch.from, props.batch.to)}</b>
        <span
          class={cx(
            "num ml-auto text-[14px] font-semibold",
            props.batch.received === props.batch.ordered ? "text-ok" : "text-ink",
          )}
        >
          {props.batch.received} / {props.batch.ordered} ш
        </span>
        <CaretRightIcon class="size-4 flex-none self-center text-ink-3" />
      </div>
      <p class="mt-0.5 text-[13px] text-ink-3">
        {props.batch.orders} захиалга · {props.batch.products} бараа
      </p>
      <Show when={props.batch.photos.length > 0}>
        <div class="scroll-x mt-2.5 flex gap-2">
          <For each={props.batch.photos} keyed={(product) => product.id}>
            {(product) => <Tile product={product()} size={52} still framed />}
          </For>
        </div>
      </Show>
    </a>
  );
}
