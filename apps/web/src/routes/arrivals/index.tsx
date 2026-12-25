import type { Batch } from "@amerik/contracts";
import { createMemo, For, Show } from "solid-js";
import CaretRightIcon from "~icons/ph/caret-right-bold";

import { ApiClient, dayRange, runEffect } from "@amerik/sdk";
import { cx } from "@amerik/ui";

import { Tile } from "../../components/Photos";
import { PageHead } from "../../components/Shell";
import { EmptyCard, Loaded, Meter, Pill, Rows, Section } from "../../components/Ui";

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
        art="plane"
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

      <Loaded class="lg:max-w-[780px]">
        <Show when={batches().length > 0} fallback={<EmptyCard title="Ачаа алга" />}>
          <For each={groups}>
            {(group) => {
              const shown = () => batches().filter((batch) => batch.open > 0 === group.open);

              return (
                <Show when={shown().length > 0}>
                  <div class="mb-5">
                    <Section title={group.title} note={shown().length}>
                      <Rows items={shown()} keyOf={(batch) => batch.from}>
                        {(batch) => <Row batch={batch()} />}
                      </Rows>
                    </Section>
                  </div>
                </Show>
              );
            }}
          </For>
        </Show>
      </Loaded>
    </div>
  );
}

function Row(props: { batch: Batch }) {
  const complete = () => props.batch.ordered > 0 && props.batch.received >= props.batch.ordered;

  return (
    <a
      href={`/arrivals/${props.batch.from}`}
      class="block px-4 py-3.5 transition-colors hover:bg-sunk/40"
    >
      <div class="flex items-center gap-2">
        <b class="num text-[16px] font-bold">{dayRange(props.batch.from, props.batch.to)}</b>
        <Show when={props.batch.open > 0} fallback={<Pill tone="ok">Нөөцөд орсон</Pill>}>
          <Pill tone="accent">{props.batch.open} ш үлдсэн</Pill>
        </Show>
        <span
          class={cx("num ml-auto text-[14px] font-semibold", complete() ? "text-ok" : "text-ink")}
        >
          {props.batch.received} / {props.batch.ordered} ш
        </span>
        <CaretRightIcon class="size-4 flex-none text-ink-3" />
      </div>
      <Meter class="mt-2" done={props.batch.received} total={props.batch.ordered} />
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
