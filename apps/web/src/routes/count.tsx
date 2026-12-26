import type { ProductId, ShelfProduct } from "@amerik/contracts";
import {
  createMemo,
  createOptimistic,
  createSignal,
  createStore,
  For,
  Loading,
  Show,
} from "solid-js";
import CheckIcon from "~icons/ph/check-bold";
import SearchIcon from "~icons/ph/magnifying-glass";

import { ApiClient, matches, runEffect } from "@amerik/sdk";
import { cx } from "@amerik/ui";

import { Tile } from "../components/Photos";
import { PageHead } from "../components/Shell";
import { Failed, Loaded, Meter, Pill, RowsOrEmpty } from "../components/Ui";
import { shelfCount, Stepper, stockText } from "../features/products/ProductsView";
import { createApiWrite } from "../lib/writes";

type Filter = "uncounted" | "diff" | "all";

const FILTERS: ReadonlyArray<{ key: Filter; label: string }> = [
  { key: "uncounted", label: "Тоолоогүй" },
  { key: "diff", label: "Зөрүүтэй" },
  { key: "all", label: "Бүгд" },
];

export default function CountPage() {
  const products = createMemo(() => runEffect(ApiClient.use((api) => api.listProducts())));
  const { send, busy, failed } = createApiWrite({ source: products });
  const [pendingId, setPendingId] = createOptimistic<ProductId | undefined>(undefined);
  const [savedId, setSavedId] = createSignal<ProductId>();
  const [drafts, setDrafts] = createStore<Record<ProductId, number>>({});
  const [query, setQuery] = createSignal("");
  const [filterOverride, setFilterOverride] = createSignal<Filter>();

  const active = createMemo(() => products().filter((product) => product.archivedAt === null));

  const countedCount = createMemo(
    () => active().filter((product) => product.stock !== null).length,
  );

  const draftOf = (product: ShelfProduct) => drafts[product.id] ?? shelfCount(product);

  const isDiff = (product: ShelfProduct) =>
    drafts[product.id] !== undefined &&
    (product.stock === null || drafts[product.id] !== shelfCount(product));

  const activeFilter = (): Filter =>
    filterOverride() ?? (active().some((product) => product.stock === null) ? "uncounted" : "all");

  const searched = createMemo(() => active().filter((product) => matches(product, query())));

  const counts = createMemo(() => ({
    uncounted: searched().filter((product) => product.stock === null).length,
    diff: searched().filter(isDiff).length,
    all: searched().length,
  }));

  const shown = createMemo(() => {
    const items = searched();

    const byFilter = {
      uncounted: items.filter((product) => product.stock === null),
      diff: items.filter(isDiff),
      all: items,
    };

    return query().trim().length > 0 ? items : byFilter[activeFilter()];
  });

  const saveCount = (product: ShelfProduct) => {
    const counted = Math.max(0, Math.round(draftOf(product)));
    setPendingId(product.id);
    setSavedId(undefined);

    send(
      (api) => api.countStock({ productId: product.id, counted, note: "Тооллого" }),
      () => {
        setDrafts((draft) => {
          delete draft[product.id];
        });
        setPendingId(undefined);
        setSavedId(product.id);
      },
    );
  };

  return (
    <div>
      <PageHead
        title="Тооллого"
        sub={
          <span class="num">
            {countedCount()} / {active().length} бараа тоологдсон
          </span>
        }
      >
        <div class="mt-2 space-y-2 lg:mt-4">
          <Meter class="max-w-xl" done={countedCount()} total={active().length} />
          <p class="max-w-xl text-[13.5px] text-ink-2">
            Тавиур дээр байгаа бүх савыг тоол. Зарагдсан ч уутлаагүй савыг систем өөрөө хасна.
          </p>
          <div class="scroll-x -mx-4 flex gap-1.5 px-4 lg:mx-0 lg:px-0" role="tablist">
            <For each={FILTERS}>
              {(candidate) => (
                <button
                  type="button"
                  role="tab"
                  class="chip"
                  aria-pressed={activeFilter() === candidate.key && !query() ? "true" : "false"}
                  onClick={() => setFilterOverride(candidate.key)}
                >
                  {candidate.label}
                  <Loading fallback={null}>
                    <span class="chip-n">{counts()[candidate.key]}</span>
                  </Loading>
                </button>
              )}
            </For>
          </div>
          <label class="field max-w-xl">
            <SearchIcon class="size-4 flex-none text-ink-3" />
            <input
              type="search"
              placeholder="Нэр эсвэл брэнд хайх…"
              value={query()}
              onInput={(event) => setQuery(event.currentTarget.value)}
            />
          </label>
        </div>
      </PageHead>

      <Loaded class="lg:max-w-[900px]">
        <Failed failure={failed()} />
        <RowsOrEmpty
          items={shown()}
          keyOf={(product) => product.id}
          empty={activeFilter() === "uncounted" ? "Бүх бараа тоологдсон" : "Бараа олдсонгүй"}
        >
          {(product) => (
            <CountRow
              product={product()}
              value={draftOf(product())}
              changed={isDiff(product())}
              busy={busy() && pendingId() === product().id}
              saved={savedId() === product().id}
              onChange={(value) =>
                setDrafts((draft) => {
                  draft[product().id] = value;
                })
              }
              onSave={() => saveCount(product())}
            />
          )}
        </RowsOrEmpty>
      </Loaded>
    </div>
  );
}

function CountRow(props: {
  product: ShelfProduct;
  value: number;
  changed: boolean;
  busy: boolean;
  saved: boolean;
  onChange: (value: number) => void;
  onSave: () => void;
}) {
  return (
    <div class={cx("px-pad py-3.5 transition-opacity", props.busy && "opacity-65")}>
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
        <div class="flex min-w-0 flex-1 items-center gap-3">
          <Tile product={props.product} size={64} still framed />
          <div class="min-w-0 flex-1">
            <a
              href={`/products/${props.product.id}`}
              class="clamp-2 block text-[15px] leading-snug font-semibold text-ink hover:underline"
            >
              {props.product.nameMn}
            </a>
            <div class="num mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-ink-3">
              <span>{props.product.brand}</span>
              <span class="sep">{props.product.count} ш</span>
              <span class="sep">
                Одоо <b class="text-ink-2">{stockText(props.product.stock)}</b>
              </span>
              <Show when={props.product.soldOnShelf > 0}>
                <span class="sep">Зарагдсан, уутлаагүй {props.product.soldOnShelf} ш</span>
              </Show>
              <Show when={props.changed}>
                <Pill tone="accent">Зөрүү</Pill>
              </Show>
              <Show when={props.saved && !props.changed}>
                <Pill tone="ok">Хадгалсан</Pill>
              </Show>
            </div>
          </div>
        </div>

        <div class="flex items-center gap-2 sm:flex-none">
          <div class="w-36 flex-none">
            <Stepper
              value={props.value}
              onChange={props.onChange}
              min={0}
              size="sm"
              label={`${props.product.nameMn} тоолсон тоо`}
            />
          </div>
          <button
            type="button"
            disabled={props.busy}
            class={cx(
              "btn btn-sm",
              props.changed || props.product.stock === null ? "btn-primary" : "btn-quiet",
            )}
            onClick={() => props.onSave()}
          >
            <CheckIcon class="size-4" />
            Хадгалах
          </button>
        </div>
      </div>
    </div>
  );
}
