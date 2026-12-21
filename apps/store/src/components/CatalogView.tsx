import type { StoreCatalog, StoreProductCard } from "@amerik/contracts";
import { createMemo, createSignal, For, Loading, Show } from "solid-js";

import { ApiClient } from "../api/client";
import { runEffect } from "../api/solid-effect";
import { CartDrawer } from "./CartDrawer";
import { Footer } from "./Footer";
import { Header } from "./Header";
import { ProductCard } from "./ProductCard";

export function CatalogView(props: {
  catalog: StoreCatalog;
  heading: string;
  subtitle?: string;
  activeCategorySlug?: string;
  activeBrandSlug?: string;
  showSearch?: boolean;
}) {
  const [query, setQuery] = createSignal("");
  const trimmedQuery = () => query().trim();

  const searchResults = createMemo(() => {
    const q = trimmedQuery();

    return q.length >= 2
      ? runEffect(ApiClient.use((api) => api.searchStoreProducts({ query: q })))
      : undefined;
  });

  const filteredProducts = (): ReadonlyArray<StoreProductCard> => {
    const base =
      trimmedQuery().length >= 2
        ? (searchResults() ?? props.catalog.products)
        : props.catalog.products;

    const byCategory = props.activeCategorySlug
      ? base.filter((p) => p.categorySlug === props.activeCategorySlug)
      : base;

    return props.activeBrandSlug
      ? byCategory.filter((p) => p.brandSlug === props.activeBrandSlug)
      : byCategory;
  };

  return (
    <div class="flex min-h-dvh flex-col bg-canvas">
      <Header config={props.catalog.storeConfig} />
      <main class="mx-auto w-full max-w-6xl flex-1 px-4 pb-10 pt-6 sm:px-6 sm:pt-8">
        <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 class="text-[26px] font-bold leading-tight tracking-tight text-ink sm:text-[32px]">
              {props.heading}
            </h1>
            <Show when={props.subtitle}>
              {(text) => <p class="mt-1.5 max-w-2xl text-[14px] text-ink-muted">{text()}</p>}
            </Show>
          </div>

          <Show when={props.showSearch !== false}>
            <div class="w-full sm:w-80">
              <label for="store-search" class="sr-only">
                Бүтээгдэхүүн хайх
              </label>
              <input
                id="store-search"
                type="search"
                value={query()}
                onInput={(event) => {
                  setQuery(event.currentTarget.value);
                }}
                placeholder="Хайх: магни, d3, омега, b12..."
                class="h-11 w-full rounded-full border border-line bg-surface px-4 text-[14px] text-ink placeholder:text-ink-muted/80 focus:border-ink/40 focus:outline-none"
              />
            </div>
          </Show>
        </div>

        <Show when={props.catalog.categories.length > 0}>
          <nav aria-label="Ангилал" class="no-scrollbar mt-5 flex gap-2 overflow-x-auto pb-1">
            <a
              href="/"
              class={
                props.activeCategorySlug === undefined && props.activeBrandSlug === undefined
                  ? "shrink-0 rounded-full border border-ink bg-ink px-3.5 py-1.5 text-[13px] font-semibold text-surface no-underline"
                  : "shrink-0 rounded-full border border-line bg-surface px-3.5 py-1.5 text-[13px] font-medium text-ink no-underline hover:border-ink/30"
              }
            >
              Бүгд
            </a>
            <For each={props.catalog.categories} keyed={(cat) => cat.id}>
              {(cat) => (
                <a
                  href={`/c/${cat().slug}`}
                  class={
                    props.activeCategorySlug === cat().slug
                      ? "shrink-0 rounded-full border border-ink bg-ink px-3.5 py-1.5 text-[13px] font-semibold text-surface no-underline"
                      : "shrink-0 rounded-full border border-line bg-surface px-3.5 py-1.5 text-[13px] font-medium text-ink no-underline hover:border-ink/30"
                  }
                >
                  {cat().name}
                </a>
              )}
            </For>
          </nav>
        </Show>

        <Show when={props.catalog.brands.length > 0}>
          <div class="no-scrollbar mt-2.5 flex gap-1.5 overflow-x-auto pb-1">
            <For each={props.catalog.brands} keyed={(brand) => brand.id}>
              {(brand) => (
                <a
                  href={`/b/${brand().slug}`}
                  class={
                    props.activeBrandSlug === brand().slug
                      ? "shrink-0 rounded-full border border-accent bg-accent-soft px-3 py-1 text-[12px] font-semibold text-accent no-underline"
                      : "shrink-0 rounded-full border border-line/80 bg-canvas px-3 py-1 text-[12px] font-medium text-ink-muted no-underline hover:border-ink/25 hover:text-ink"
                  }
                >
                  {brand().name}
                </a>
              )}
            </For>
          </div>
        </Show>

        <Loading
          fallback={
            <div class="mt-6 grid grid-cols-2 gap-3.5 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
              <div class="aspect-[3/4] animate-pulse rounded-2xl bg-surface" />
              <div class="aspect-[3/4] animate-pulse rounded-2xl bg-surface" />
            </div>
          }
        >
          <Show
            when={filteredProducts().length > 0}
            fallback={
              <div class="mt-10 rounded-2xl border border-line bg-surface px-6 py-12 text-center">
                <p class="text-[15px] font-semibold text-ink">Илэрц олдсонгүй</p>
                <p class="mt-1 text-[13px] text-ink-muted">
                  Өөр түлхүүр үг эсвэл ангилал сонгож үзнэ үү.
                </p>
                <Show when={trimmedQuery().length > 0}>
                  <button
                    type="button"
                    onClick={() => {
                      setQuery("");
                    }}
                    class="mt-4 inline-flex h-9 items-center justify-center rounded-full border border-line bg-canvas px-4 text-[13px] font-semibold text-ink"
                  >
                    Хайлт цэвэрлэх
                  </button>
                </Show>
              </div>
            }
          >
            <div class="mt-6 grid grid-cols-2 gap-3.5 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
              <For each={filteredProducts()} keyed={(product) => product.id}>
                {(product, index) => <ProductCard product={product()} eager={index() < 4} />}
              </For>
            </div>
          </Show>
        </Loading>
      </main>
      <Footer config={props.catalog.storeConfig} />
      <CartDrawer config={props.catalog.storeConfig} />
    </div>
  );
}
