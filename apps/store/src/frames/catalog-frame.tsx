"use server";

import type { StoreConfigView, StoreProductCard } from "@amerik/contracts";
import { ApiClient } from "@amerik/sdk";
import type { Slot } from "@solidjs/web/frames/server";
import { For, Show } from "solid-js";

import { runServerEffect } from "../api/server-rpc";
import { fetchStoreCatalog } from "../api/store-read";
import { SeoHead } from "../components/SeoHead";
import { StaticFooter, StaticProductCard } from "./frame-helpers";
import { isBeforeCutoffNow } from "./server-time";

export type CatalogFrameInput = {
  readonly heading?: string | null;
  readonly subtitle?: string | null;
  readonly activeCategorySlug?: string | null;
  readonly activeBrandSlug?: string | null;
};

export type CatalogResultsFrameInput = {
  readonly activeCategorySlug?: string | null;
  readonly activeBrandSlug?: string | null;
  readonly searchQuery: string;
};

type CatalogFrameSlots = {
  header: Slot<{ config: StoreConfigView; beforeCutoff: boolean }>;
  search: Slot;
  results: Slot;
  cartDrawer: Slot<{ config: StoreConfigView }>;
};

type CatalogResultsFrameSlots = {
  clearSearch: Slot;
};

const filterProducts = (
  products: ReadonlyArray<StoreProductCard>,
  activeCategorySlug: string | null | undefined,
  activeBrandSlug: string | null | undefined,
) => {
  const byCategory = activeCategorySlug
    ? products.filter((product) => product.categorySlug === activeCategorySlug)
    : products;

  return activeBrandSlug
    ? byCategory.filter((product) => product.brandSlug === activeBrandSlug)
    : byCategory;
};

const buildItemListJsonLd = (
  name: string | undefined,
  products: ReadonlyArray<StoreProductCard>,
) => {
  const itemListElement = products.slice(0, 24).map((product, index) => ({
    "@type": "ListItem",
    position: index + 1,
    url: `https://amerikvitamin.mn/p/${product.slug}`,
    name: product.nameMn,
  }));

  return JSON.stringify(
    name
      ? { "@context": "https://schema.org", "@type": "ItemList", name, itemListElement }
      : { "@context": "https://schema.org", "@type": "ItemList", itemListElement },
  );
};

export async function catalogResultsFrame(input: CatalogResultsFrameInput) {
  const trimmed = input.searchQuery.trim();

  const baseProducts =
    trimmed.length === 0
      ? (await fetchStoreCatalog()).products
      : await runServerEffect(ApiClient.use((api) => api.searchStoreProducts({ query: trimmed })));

  const filteredProducts = filterProducts(
    baseProducts,
    input.activeCategorySlug,
    input.activeBrandSlug,
  );

  return (props: CatalogResultsFrameSlots) => (
    <Show
      when={filteredProducts.length > 0}
      fallback={
        <div class="mt-8 rounded-2xl border border-line bg-surface px-6 py-12 text-center">
          <p class="text-[15px] font-semibold text-ink">Илэрц олдсонгүй</p>
          <p class="mt-1 text-[13px] text-ink-muted">
            Өөр түлхүүр үг эсвэл ангилал сонгож үзнэ үү.
          </p>
          <Show when={trimmed.length > 0}>
            <props.clearSearch />
          </Show>
        </div>
      }
    >
      <div class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
        <For each={filteredProducts} keyed={(product) => product.id}>
          {(product, index) => (
            <StaticProductCard product={product()} priority={index() === 0} eager={index() < 4} />
          )}
        </For>
      </div>
    </Show>
  );
}

export async function catalogFrame(input: CatalogFrameInput) {
  const catalog = await fetchStoreCatalog();
  const beforeCutoff = isBeforeCutoffNow(catalog.storeConfig);

  const filteredProducts = filterProducts(
    catalog.products,
    input.activeCategorySlug,
    input.activeBrandSlug,
  );

  const matchedCategory = input.activeCategorySlug
    ? catalog.categories.find((cat) => cat.slug === input.activeCategorySlug)
    : undefined;

  const matchedBrand = input.activeBrandSlug
    ? catalog.brands.find((brand) => brand.slug === input.activeBrandSlug)
    : undefined;

  const heading =
    matchedCategory?.name ??
    matchedBrand?.name ??
    input.heading ??
    input.activeCategorySlug ??
    input.activeBrandSlug ??
    "Бүх бүтээгдэхүүн";

  const subtitle =
    input.subtitle ??
    (matchedCategory || matchedBrand
      ? `${filteredProducts.length} бүтээгдэхүүн`
      : "АНУ-аас импортлосон витамин, эрдэс бодис, өдөр тутмын нэмэлт бүтээгдэхүүн.");

  const seoTitle =
    matchedCategory || matchedBrand
      ? `${heading} — Amerik Vitamin`
      : "Amerik Vitamin — АНУ-аас импортлосон витамин, эрдэс бодис";

  const seoDescription = matchedCategory
    ? `${heading} ангиллын бүтээгдэхүүнүүд. АНУ-аас импортлосон витамин, эрдэс бодис.`
    : matchedBrand
      ? `${heading} брэндийн бүтээгдэхүүнүүд. АНУ-аас импортлосон витамин, эрдэс бодис.`
      : "АНУ-аас импортлосон витамин, эрдэс бодис, хүнсний нэмэлт. Улаанбаатар хотод өдөр бүр хүргэлттэй.";

  const canonicalPath = matchedCategory
    ? `/c/${matchedCategory.slug}`
    : matchedBrand
      ? `/b/${matchedBrand.slug}`
      : input.activeCategorySlug
        ? `/c/${input.activeCategorySlug}`
        : input.activeBrandSlug
          ? `/b/${input.activeBrandSlug}`
          : "/";

  const jsonLd = buildItemListJsonLd(
    matchedCategory || matchedBrand ? heading : undefined,
    filteredProducts,
  );

  return (props: CatalogFrameSlots) => (
    <div class="flex min-h-dvh flex-col bg-canvas">
      <SeoHead
        title={seoTitle}
        description={seoDescription}
        canonical={canonicalPath}
        jsonLd={jsonLd}
      />
      <props.header config={catalog.storeConfig} beforeCutoff={beforeCutoff} />

      <main class="mx-auto w-full max-w-6xl flex-1 px-4 pb-10 pt-4 sm:px-6 sm:pt-5">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 class="text-[24px] font-bold leading-tight tracking-tight text-ink sm:text-[28px]">
              {heading}
            </h1>
            <p class="mt-1 max-w-2xl text-[13.5px] text-ink-muted">{subtitle}</p>
          </div>

          <props.search />
        </div>

        <Show when={catalog.categories.length > 0}>
          <nav aria-label="Ангилал" class="no-scrollbar mt-3.5 flex gap-2 overflow-x-auto pb-1">
            <a
              href="/"
              class={
                (input.activeCategorySlug ?? null) === null &&
                (input.activeBrandSlug ?? null) === null
                  ? "shrink-0 rounded-full border border-ink bg-ink px-3.5 py-1.5 text-[13px] font-semibold text-surface no-underline"
                  : "shrink-0 rounded-full border border-line bg-surface px-3.5 py-1.5 text-[13px] font-medium text-ink no-underline hover:border-ink/30"
              }
            >
              Бүгд
            </a>
            <For each={catalog.categories} keyed={(cat) => cat.id}>
              {(cat) => (
                <a
                  href={`/c/${cat().slug}`}
                  class={
                    input.activeCategorySlug === cat().slug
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

        <Show when={catalog.brands.length > 0}>
          <div class="no-scrollbar mt-2 flex gap-1.5 overflow-x-auto pb-1">
            <For each={catalog.brands} keyed={(brand) => brand.id}>
              {(brand) => (
                <a
                  href={`/b/${brand().slug}`}
                  class={
                    input.activeBrandSlug === brand().slug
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

        <props.results />

        <div data-initial-catalog="true">
          <Show
            when={filteredProducts.length > 0}
            fallback={
              <div class="mt-8 rounded-2xl border border-line bg-surface px-6 py-12 text-center">
                <p class="text-[15px] font-semibold text-ink">Илэрц олдсонгүй</p>
                <p class="mt-1 text-[13px] text-ink-muted">
                  Өөр түлхүүр үг эсвэл ангилал сонгож үзнэ үү.
                </p>
              </div>
            }
          >
            <div class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
              <For each={filteredProducts} keyed={(product) => product.id}>
                {(product, index) => (
                  <StaticProductCard
                    product={product()}
                    priority={index() === 0}
                    eager={index() < 4}
                  />
                )}
              </For>
            </div>
          </Show>
        </div>
      </main>

      <StaticFooter config={catalog.storeConfig} />
      <props.cartDrawer config={catalog.storeConfig} />
    </div>
  );
}
