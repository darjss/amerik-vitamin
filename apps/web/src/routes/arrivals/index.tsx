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
import { EmptyState, Pill, Problem } from "../../ui";

const groups = [
  { title: "Тоолох", open: true },
  { title: "Тоолсон", open: false },
];

export default function Arrivals() {
  const batches = createMemo(() => runEffect(ApiClient.use((api) => api.listBatches())));

  const openBatches = () => batches().filter((batch) => batch.open > 0);
  const openUnits = () => openBatches().reduce((sum, batch) => sum + batch.open, 0);

  return (
    <div>
      <PageHead
        title="Ачаа"
        sub={
          <span class="num">
            Amazon-оос захиалсан өдрөөр
            <Show when={openBatches().length > 0}>
              <span class="sep">{openBatches().length} нээлттэй</span>
              <span class="sep">{openUnits()} ш үлдсэн</span>
            </Show>
          </span>
        }
      />

      <Errored fallback={(error) => <Problem error={error()} />}>
        <Loading fallback={<ListSkeleton />}>
          <div class="enter lg:max-w-[780px]">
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
                      <section class="mb-5">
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
  const ratio = () =>
    props.batch.ordered > 0 ? Math.min(1, props.batch.received / props.batch.ordered) : 0;

  const complete = () => props.batch.ordered > 0 && props.batch.received >= props.batch.ordered;

  return (
    <a
      href={`/arrivals/${props.batch.from}`}
      class="block px-4 py-3.5 transition-colors hover:bg-sunk/40"
    >
      <div class="flex items-center gap-2">
        <b class="num text-[16px] font-bold">{dayRange(props.batch.from, props.batch.to)}</b>
        <Show
          when={props.batch.open > 0}
          fallback={<Pill tone="ok">Нөөцөд орсон</Pill>}
        >
          <Pill tone="accent">{props.batch.open} ш үлдсэн</Pill>
        </Show>
        <span
          class={cx(
            "num ml-auto text-[14px] font-semibold",
            complete() ? "text-ok" : "text-ink",
          )}
        >
          {props.batch.received} / {props.batch.ordered} ш
        </span>
        <CaretRightIcon class="size-4 flex-none text-ink-3" />
      </div>
      <div class="meter mt-2" data-full={complete() ? "" : undefined}>
        <i style={{ transform: `scaleX(${ratio()})` }} />
      </div>
      <p class="num mt-1.5 text-[13px] text-ink-3">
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
