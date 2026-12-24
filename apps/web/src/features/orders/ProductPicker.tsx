import type { ProductRow } from "@amerik/contracts";
import { money } from "@amerik/sdk";
import { createSignal, Errored, For, isPending, Loading, Show, useContext } from "solid-js";

import { Tile } from "../../components/Photos";
import { GridSkeleton } from "../../components/Skeletons";
import { Drawer, Problem } from "../../components/Ui";
import { Reads } from "../../lib/reads";
import { button, cx } from "../../lib/styles";
import {
  LoadMore,
  ProductFilters,
  PRODUCTS_PER_LOAD,
  ProductSearch,
} from "../products/ProductBrowse";

type Line = { readonly product: ProductRow; readonly quantity: number };

export function ProductPicker(props: {
  open: boolean;
  lines: ReadonlyArray<Line>;
  onAdd: (product: ProductRow) => void;
  onClose: () => void;
}) {
  return (
    <Drawer open={props.open} title="Бараа нэмэх" onClose={props.onClose} class="h-[90dvh] pb-0">
      <Show when={props.open}>
        <Choices lines={props.lines} onAdd={props.onAdd} onClose={props.onClose} />
      </Show>
    </Drawer>
  );
}

function Choices(props: {
  lines: ReadonlyArray<Line>;
  onAdd: (product: ProductRow) => void;
  onClose: () => void;
}) {
  let top: HTMLElement | undefined;
  const reads = useContext(Reads);
  const options = reads.catalogOptions.createRead(() => []);
  const [query, setQuery] = createSignal("");
  const [brand, setBrand] = createSignal<string>();
  const [category, setCategory] = createSignal<string>();
  const [limit, setLimit] = createSignal(PRODUCTS_PER_LOAD);

  const list = reads.productList.createRead(() => [
    {
      view: "to_order",
      query: query().slice(0, 100) || undefined,
      brand: brand(),
      category: category(),
      limit: limit(),
    },
  ]);

  const fromTheTop =
    <A,>(set: (value: A) => void) =>
    (value: A) => {
      set(value);
      setLimit(PRODUCTS_PER_LOAD);
      top?.closest("[role=dialog]")?.scrollTo({ top: 0 });
    };

  const quantityOf = (product: ProductRow) =>
    props.lines.find((line) => line.product.id === product.id)?.quantity ?? 0;

  const pieces = () => props.lines.reduce((sum, line) => sum + line.quantity, 0);

  const subtotal = () =>
    props.lines.reduce((sum, line) => sum + line.product.price * line.quantity, 0);

  return (
    <>
      <div
        ref={(element) => {
          top = element;
        }}
        class="sticky top-0 z-10 -mx-5 grid gap-1.5 bg-bg px-5 pb-3"
      >
        <ProductSearch query={query()} onQuery={fromTheTop(setQuery)} />
        <ProductFilters
          options={options()}
          brand={brand()}
          category={category()}
          onBrand={fromTheTop(setBrand)}
          onCategory={fromTheTop(setCategory)}
        />
      </div>

      <div class="flex-1">
        <Errored fallback={(error) => <Problem error={error()} />}>
          <Loading fallback={<GridSkeleton />}>
            <div
              class={cx(
                "grid grid-cols-3 gap-x-3 gap-y-5 pt-1 transition-opacity sm:grid-cols-4",
                isPending(() => list()) && limit() === PRODUCTS_PER_LOAD && "opacity-60",
              )}
            >
              <For each={list().products} keyed={(product) => product.id}>
                {(product) => (
                  <Choice
                    product={product()}
                    quantity={quantityOf(product())}
                    onAdd={() => props.onAdd(product())}
                  />
                )}
              </For>
            </div>
            <Show when={list().total === 0}>
              <p class="py-6 text-center text-[13.5px] text-ink-2">Ийм бараа алга</p>
            </Show>
            <LoadMore
              shown={list().products.length}
              total={list().total}
              onMore={(shown) => setLimit(shown + PRODUCTS_PER_LOAD)}
            />
          </Loading>
        </Errored>
      </div>

      <div class="sticky bottom-0 z-10 -mx-5 bg-bg px-5 pt-3 pb-[calc(env(safe-area-inset-bottom)+16px)] shadow-[0_-1px_0_var(--color-line)]">
        <button
          type="button"
          class={button({ tone: "primary", wide: true })}
          onClick={() => props.onClose()}
        >
          {pieces() === 0 ? "Болсон" : `Болсон · ${pieces()} ш · ${money(subtotal())}`}
        </button>
      </div>
    </>
  );
}

function Choice(props: { product: ProductRow; quantity: number; onAdd: () => void }) {
  return (
    <button
      type="button"
      onClick={() => props.onAdd()}
      class={cx(
        "block min-w-0 text-left transition-transform active:scale-[0.96]",
        props.product.stock === 0 && "opacity-45",
      )}
    >
      <span class={cx("block rounded-[var(--radius)]", props.quantity > 0 && "ring-2 ring-ink")}>
        <Tile product={props.product} quantity={props.quantity || undefined} still framed />
      </span>
      <span class="clamp-2 mt-2 block text-[13.5px] leading-snug font-semibold">
        {props.product.name}
      </span>
      <span class="block truncate text-[12px] text-ink-3">
        {props.product.count} ш · {props.product.brand}
      </span>
      <span class="num mt-0.5 block text-[13.5px] font-bold">
        {props.product.stock === 0 ? "Дууссан" : money(props.product.price)}
      </span>
    </button>
  );
}
