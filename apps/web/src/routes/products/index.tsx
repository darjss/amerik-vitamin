import { LOW_STOCK, ProductSort } from "@amerik/contracts";
import type { BrowseProducts, ProductId, ProductRow } from "@amerik/contracts";
import { useSearchParams } from "@solidjs/router";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { createOptimistic, createSignal, Errored, For, Loading, Show, useContext } from "solid-js";
import ChevronRightIcon from "~icons/ph/caret-right-bold";
import CoinsIcon from "~icons/ph/coins";
import MinusIcon from "~icons/ph/minus-bold";
import PlusIcon from "~icons/ph/plus-bold";
import TrendIcon from "~icons/ph/trend-up";

import { ApiClient, createWrite, money } from "@amerik/sdk";

import { KeepPlace } from "../../components/KeepPlace";
import { Tile } from "../../components/Photos";
import { PageHead, useIsOwner } from "../../components/Shell";
import { ListSkeleton } from "../../components/Skeletons";
import { EmptyState, Failed, Problem, Tag } from "../../components/Ui";
import {
  LoadMore,
  ProductFilters,
  ProductSearch,
  PRODUCTS_PER_LOAD,
} from "../../features/products/ProductBrowse";
import { marginLabel, PRICE_STEP } from "../../features/products/ProductsView";
import { formIcon } from "../../lib/icons";
import { preloadWith, Reads } from "../../lib/reads";
import { cx } from "../../lib/styles";
import { formText } from "../../lib/words";

const views = [
  { key: "attention", label: "Анхаарах" },
  { key: "top", label: "Их зарагддаг" },
  { key: "all", label: "Бүгд" },
  { key: "archived", label: "Архив" },
] as const;

type ListParams = {
  view?: string;
  q?: string;
  brand?: string;
  category?: string;
  sort?: string;
  shown?: string;
};

const listInput = (params: ListParams): BrowseProducts => ({
  view: views.find((candidate) => candidate.key === params.view)?.key ?? "attention",
  query: params.q?.slice(0, 100) || undefined,
  brand: params.brand || undefined,
  category: params.category || undefined,
  sort: Option.getOrUndefined(Schema.decodeUnknownOption(ProductSort)(params.sort)),
  limit: Math.min(5000, Math.max(PRODUCTS_PER_LOAD, Math.trunc(Number(params.shown)) || 0)),
});

export const route = {
  preload: preloadWith((reads, { location }) => {
    reads.productList.preload(listInput(location.query));
    reads.catalogOptions.preload();
  }),
};

export default function Products() {
  const isOwner = useIsOwner();
  const reads = useContext(Reads);
  const [params, setParams] = useSearchParams<ListParams>();
  const input = () => listInput(params);
  const list = reads.productList.createRead(() => [input()]);
  const options = reads.catalogOptions.createRead(() => []);
  const { write, busy, failed, setFailed } = createWrite({ source: list });
  const [pendingId, setPendingId] = createOptimistic<ProductId | undefined>(undefined);

  const filter = (change: ListParams) =>
    setParams({ ...change, shown: undefined }, { replace: true });

  const viewHref = (view: string) => {
    const kept = Object.entries({ view, brand: params.brand, category: params.category });

    return `/products?${new URLSearchParams(
      kept.flatMap(([key, value]) => (value ? [[key, value]] : [])),
    )}`;
  };

  const adjustStock = (product: ProductRow, delta: number) => {
    const next = Math.max(0, (product.stock ?? 0) + delta);
    setPendingId(product.id);
    setFailed(undefined);

    void write(
      ApiClient.use((api) => api.countStock({ productId: product.id, counted: next })),
      () => setPendingId(undefined),
    );
  };

  const adjustPrice = (product: ProductRow, delta: number) => {
    const next = Math.max(PRICE_STEP, product.price + delta);
    setPendingId(product.id);
    setFailed(undefined);

    void write(
      ApiClient.use((api) => api.setPrice({ productId: product.id, price: next })),
      () => setPendingId(undefined),
    );
  };

  const toggleArchive = (product: ProductRow) => {
    setPendingId(product.id);
    setFailed(undefined);

    void write(
      ApiClient.use((api) =>
        api.archiveProduct({ productId: product.id, archived: product.archivedAt === null }),
      ),
      () => setPendingId(undefined),
    );
  };

  return (
    <div>
      <PageHead
        title="Бараа"
        art="orange"
        action={
          <div class="flex items-center gap-1.5">
            <a href="/count" class="btn btn-line btn-sm">
              Тоолох
            </a>
            <Show when={isOwner()}>
              <a href="/products/new" class="btn btn-quiet btn-sm">
                <PlusIcon class="size-4" />
                Шинэ
              </a>
            </Show>
          </div>
        }
      >
        <div class="mt-2 space-y-2 lg:mt-4">
          <div class="scroll-x -mx-4 flex gap-1.5 px-4 lg:mx-0 lg:px-0" role="tablist">
            <For each={views}>
              {(candidate) => (
                <a
                  href={viewHref(candidate.key)}
                  role="tab"
                  class="chip"
                  aria-pressed={input().view === candidate.key && !input().query ? "true" : "false"}
                >
                  {candidate.label}
                  <Loading fallback={null}>
                    <span class="chip-n">{list().counts[candidate.key]}</span>
                  </Loading>
                </a>
              )}
            </For>
          </div>
          <div class="max-w-xl space-y-1.5">
            <ProductSearch
              query={params.q ?? ""}
              onQuery={(query) => filter({ q: query || undefined })}
            />
            <ProductFilters
              options={options()}
              brand={params.brand}
              category={params.category}
              sort={params.sort}
              onBrand={(brand) => filter({ brand })}
              onCategory={(category) => filter({ category })}
              onSort={(sort) => filter({ sort })}
            />
          </div>
        </div>
      </PageHead>

      <Errored fallback={(error) => <Problem error={error()} />}>
        <Loading fallback={<ListSkeleton />}>
          <div class="enter lg:max-w-[1040px]">
            <Failed failure={failed()} />
            <Show
              when={list().products.length > 0}
              fallback={
                <div class="card">
                  <EmptyState title="Бараа олдсонгүй" />
                </div>
              }
            >
              <div class="card divide overflow-hidden">
                <For each={list().products} keyed={(product) => product.id}>
                  {(product) => (
                    <CardRow
                      product={product()}
                      isOwner={isOwner()}
                      busy={busy() && pendingId() === product().id}
                      locked={reads.productList.isOld(list())}
                      onStock={(delta) => adjustStock(product(), delta)}
                      onPrice={(delta) => adjustPrice(product(), delta)}
                      onToggleArchive={() => toggleArchive(product())}
                    />
                  )}
                </For>
              </div>
              <KeepPlace />
              <LoadMore
                shown={list().products.length}
                total={list().total}
                onMore={(shown) =>
                  setParams({ shown: String(shown + PRODUCTS_PER_LOAD) }, { replace: true })
                }
              />
            </Show>
          </div>
        </Loading>
      </Errored>
    </div>
  );
}

function CardRow(props: {
  product: ProductRow;
  isOwner: boolean;
  busy: boolean;
  locked: boolean;
  onStock: (delta: number) => void;
  onPrice: (delta: number) => void;
  onToggleArchive: () => void;
}) {
  const [priceOpen, setPriceOpen] = createSignal(false);
  const active = () => props.product.archivedAt === null;
  const stock = () => props.product.stock ?? 0;

  return (
    <div class={cx("px-pad py-3.5 transition-opacity", props.busy && "opacity-65")}>
      <div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-4">
        <div class="flex min-w-0 flex-1 items-center gap-3">
          <a
            href={`/products/${props.product.id}`}
            class={cx("flex-none", !active() && "opacity-50")}
          >
            <Tile product={props.product} size={64} still framed />
          </a>
          <div class="min-w-0 flex-1">
            <a
              href={`/products/${props.product.id}`}
              class="clamp-2 block text-[15px] leading-snug font-semibold text-ink hover:underline"
            >
              {props.product.nameMn}
            </a>
            <div class="mt-0.5 text-[12.5px] text-ink-3">{props.product.brand}</div>
            <div class="mt-1.5 flex flex-wrap items-center gap-1.5">
              <Tag icon={formIcon[props.product.form]} label={formText[props.product.form]}>
                {props.product.count} ш
              </Tag>
              <Show when={props.product.sold30 > 0}>
                <Tag icon={TrendIcon}>сард {props.product.sold30}</Tag>
              </Show>
              <Show when={props.product.cost !== null}>
                <Tag icon={CoinsIcon}>
                  ашиг {marginLabel(props.product.price, props.product.cost)}
                </Tag>
              </Show>
            </div>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2 lg:flex-none">
          <Show
            when={props.isOwner}
            fallback={
              <span class="num inline-flex h-9 items-center rounded-[var(--radius)] bg-sunk px-2.5 text-[14.5px] font-bold text-ink">
                {money(props.product.price)}
              </span>
            }
          >
            <button
              type="button"
              class={cx(
                "num inline-flex h-9 items-center gap-1.5 rounded-[var(--radius)] px-2.5 text-[14.5px] font-bold transition-colors",
                priceOpen()
                  ? "bg-accent-soft text-accent-text"
                  : "bg-sunk text-ink hover:opacity-85",
              )}
              onClick={() => setPriceOpen((open) => !open)}
            >
              {money(props.product.price)}
            </button>
          </Show>

          <div
            class="stepper stepper-sm"
            role="group"
            aria-label={`${props.product.nameMn} үлдэгдэл`}
          >
            <button
              type="button"
              aria-label="Хасах"
              disabled={props.busy || props.locked || stock() <= 0}
              onClick={() => props.onStock(-1)}
            >
              <MinusIcon class="size-3.5" />
            </button>
            <span
              class={cx(
                "v num",
                props.product.stock !== null && props.product.stock <= 0
                  ? "text-bad"
                  : props.product.stock !== null && props.product.stock <= LOW_STOCK
                    ? "text-warn"
                    : "text-ink",
              )}
            >
              {props.product.stock === null ? "—" : props.product.stock}
            </span>
            <button
              type="button"
              aria-label="Нэмэх"
              disabled={props.busy || props.locked}
              onClick={() => props.onStock(1)}
            >
              <PlusIcon class="size-3.5" />
            </button>
          </div>

          <Show when={props.isOwner}>
            <button
              type="button"
              role="switch"
              aria-checked={active() ? "true" : "false"}
              aria-label={active() ? "Идэвхтэй" : "Архивласан"}
              disabled={props.busy || props.locked}
              class="toggle"
              data-on={active() ? "" : undefined}
              onClick={() => props.onToggleArchive()}
            >
              <span />
            </button>
          </Show>

          <a
            href={`/products/${props.product.id}`}
            aria-label="Дэлгэрэнгүй"
            class="btn btn-ghost btn-icon btn-sm"
          >
            <ChevronRightIcon class="size-4" />
          </a>
        </div>
      </div>

      <Show when={props.isOwner && priceOpen()}>
        <div class="mt-2.5 flex flex-wrap items-center gap-2 rounded-[var(--radius)] bg-sunk/60 px-3 py-2">
          <button
            type="button"
            disabled={props.busy || props.locked || props.product.price <= PRICE_STEP}
            class="btn btn-line btn-sm num"
            onClick={() => props.onPrice(-PRICE_STEP)}
          >
            −5,000₮
          </button>
          <span class="num flex-1 text-center text-[15px] font-bold">
            {money(props.product.price)}
            <span class="ml-2 text-[13px] font-semibold text-ink-3">
              ашиг {marginLabel(props.product.price, props.product.cost)}
            </span>
          </span>
          <button
            type="button"
            disabled={props.busy || props.locked}
            class="btn btn-line btn-sm num"
            onClick={() => props.onPrice(PRICE_STEP)}
          >
            +5,000₮
          </button>
        </div>
      </Show>
    </div>
  );
}
