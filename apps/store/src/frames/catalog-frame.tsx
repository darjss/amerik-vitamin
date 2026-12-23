"use server";

import * as Match from "effect/Match";

import type { StoreConfigView, StoreProductCard } from "@amerik/contracts";
import { toCartProductSeed } from "../lib/cart";
import { COLLECTION_NAMES, inCollection, POPULAR_SLUGS } from "../lib/collections";
import { ApiClient } from "@amerik/sdk";
import type { Slot } from "@solidjs/web/frames/server";
import { For, Show } from "solid-js";

import { runServerEffect } from "../api/server-rpc";
import { fetchStoreCatalog } from "../api/store-read";
import { SeoHead } from "../components/SeoHead";
import type { FinderPriority } from "../lib/finder";
import { FINDER_TOPICS } from "../lib/finder";
import { supply } from "../lib/store-format";
import { StaticFooter, StaticProductCard } from "./frame-helpers";

export type CatalogFrameInput = {
  readonly activeCategorySlug?: string | null;
  readonly activeBrandSlug?: string | null;
  readonly page?: number;
};

export type CatalogResultsFrameInput = {
  readonly activeCategorySlug?: string | null;
  readonly activeBrandSlug?: string | null;
  readonly searchQuery: string;
};

type CatalogFrameSlots = {
  header: Slot;
  search: Slot;
  save: Slot<{ slug: string }>;
  help: Slot;
  results: Slot;
  cartDrawer: Slot<{ config: StoreConfigView }>;
};

type CatalogResultsFrameSlots = {
  clearSearch: Slot;
  save: Slot<{ slug: string }>;
};

const PAGE_SIZE = 48;

const pageHref = (path: string, page: number) => (page > 1 ? `${path}?page=${page}` : path);

const filterProducts = (
  products: ReadonlyArray<StoreProductCard>,
  activeCategorySlug: string | null | undefined,
  activeBrandSlug: string | null | undefined,
) => {
  const slug = activeCategorySlug?.replace(/-budget$/u, "");

  const byCategory = products.filter(
    (product) =>
      (!slug || inCollection(product, slug)) &&
      (!activeCategorySlug?.endsWith("-budget") || product.price <= 100000),
  );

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

export async function savedProducts(slugs: readonly string[]) {
  const catalog = await fetchStoreCatalog();

  return catalog.products.filter((p) => slugs.includes(p.slug)).map(toCartProductSeed);
}

export async function finderPicks(input: {
  readonly topic: string;
  readonly option: number;
  readonly priority: FinderPriority;
}) {
  const topic = FINDER_TOPICS.find((entry) => entry.slug === input.topic);
  const pattern = topic?.options[input.option]?.pattern;
  const catalog = await fetchStoreCatalog();

  const matches = catalog.products
    .filter(
      (product) =>
        topic !== undefined &&
        pattern !== undefined &&
        product.stock !== 0 &&
        inCollection(product, topic.slug) &&
        pattern.test(product.slug),
    )
    .map((product) => {
      const { days, perDay } = supply(product);

      return { seed: toCartProductSeed(product), days, perDay, dailyUnits: product.dailyUnits };
    });

  const score = (entry: (typeof matches)[number]) =>
    Match.value(input.priority).pipe(
      Match.when("price", () => entry.seed.price),
      Match.when("days", () => -(entry.days ?? 0)),
      Match.when("perDay", () => entry.perDay ?? Number.MAX_SAFE_INTEGER),
      Match.exhaustive,
    );

  return matches.toSorted((a, b) => score(a) - score(b)).slice(0, 3);
}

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
        <div class="patch mt-8 px-6 py-12 text-center">
          <p class="text-[19px] font-bold">Олдсонгүй</p>
          <p class="mt-1 text-ink-muted">Өөр үгээр хайж үзээрэй.</p>
          <Show when={trimmed.length > 0}>
            <props.clearSearch />
          </Show>
        </div>
      }
    >
      <div class="grid-shelf mt-6">
        <For each={filteredProducts} keyed={(product) => product.id}>
          {(product, index) => (
            <StaticProductCard
              save={<props.save $key={product().id} slug={product().slug} />}
              product={product()}
              priority={index() === 0}
              eager={index() < 4}
            />
          )}
        </For>
      </div>
    </Show>
  );
}

export async function catalogFrame(input: CatalogFrameInput) {
  const [sections, catalog] = await Promise.all([import("./home-sections"), fetchStoreCatalog()]);

  const { HomeBand, HomeHero, HomeJourney, HomeKinds, HomeLineup, HomePairs, HomeQuestions } =
    sections;

  const home = !input.activeCategorySlug && !input.activeBrandSlug;
  const slug = input.activeCategorySlug?.replace(/-budget$/u, "");
  const collection = COLLECTION_NAMES.get(slug ?? "");
  const map = new Map(catalog.products.map((p) => [p.slug, p]));

  const featured = POPULAR_SLUGS.flatMap((id) => map.get(id) ?? []).filter((p) => p.stock !== 0);

  const filteredProducts = home
    ? [...new Set([...featured, ...catalog.products])].slice(0, 8)
    : filterProducts(catalog.products, input.activeCategorySlug, input.activeBrandSlug);

  const pageCount = Math.max(1, Math.ceil(filteredProducts.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.trunc(input.page ?? 1) || 1), pageCount);
  const pageProducts = filteredProducts.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const matchedCategory = input.activeCategorySlug
    ? catalog.categories.find((cat) => cat.slug === slug)
    : undefined;

  const matchedBrand = input.activeBrandSlug
    ? catalog.brands.find((brand) => brand.slug === input.activeBrandSlug)
    : undefined;

  const heading =
    collection ??
    matchedCategory?.name ??
    matchedBrand?.name ??
    input.activeCategorySlug ??
    input.activeBrandSlug ??
    "Бүх бүтээгдэхүүн";

  const baseTitle =
    collection || matchedCategory || matchedBrand
      ? `${heading} — Amerik Vitamin`
      : "Amerik Vitamin — АНУ-аас импортлосон витамин, эрдэс бодис";

  const seoTitle = page > 1 ? `${baseTitle} · ${page}-р хуудас` : baseTitle;

  const seoDescription = matchedCategory
    ? `${heading} ангиллын бүтээгдэхүүнүүд. АНУ-аас импортлосон витамин, эрдэс бодис.`
    : matchedBrand
      ? `${heading} брэндийн бүтээгдэхүүнүүд. АНУ-аас импортлосон витамин, эрдэс бодис.`
      : "АНУ-аас импортлосон витамин, эрдэс бодис, хүнсний нэмэлт. Улаанбаатар хотод өдөр бүр хүргэлттэй.";

  const canonicalPath = input.activeCategorySlug?.endsWith("-budget")
    ? `/c/${input.activeCategorySlug}`
    : matchedCategory
      ? `/c/${matchedCategory.slug}`
      : matchedBrand
        ? `/b/${matchedBrand.slug}`
        : input.activeCategorySlug
          ? `/c/${input.activeCategorySlug}`
          : input.activeBrandSlug
            ? `/b/${input.activeBrandSlug}`
            : "/";

  const jsonLd = buildItemListJsonLd(
    collection || matchedCategory || matchedBrand ? heading : undefined,
    pageProducts,
  );

  return (props: CatalogFrameSlots) => (
    <div class="flex min-h-dvh flex-col bg-canvas">
      <SeoHead
        title={seoTitle}
        description={seoDescription}
        canonical={pageHref(canonicalPath, page)}
        preloadImage={home ? "/sewn/quilt.avif" : undefined}
        jsonLd={jsonLd}
      />
      <props.header />

      <main class="flex-1 overflow-x-clip">
        <Show when={home}>
          <HomeHero />
          <HomeKinds help={<props.help />} />
          <section class="shell mt-14">
            <h2 class="big">Онцлох бараа</h2>
            <div class="grid-shelf mt-6">
              <For each={pageProducts} keyed={(product) => product.id}>
                {(product) => (
                  <StaticProductCard
                    save={<props.save $key={product().id} slug={product().slug} />}
                    product={product()}
                  />
                )}
              </For>
            </div>
            <a class="cloth all" href="/c/all">
              Бүх {catalog.products.length} барааг харах
            </a>
          </section>
          <HomeBand total={catalog.products.length} />
          <HomeLineup products={catalog.products} />
          <HomeJourney />
          <HomePairs />
          <HomeQuestions config={catalog.storeConfig} />
        </Show>
        <Show when={!home}>
          <section id="shelf" class="shell pt-5">
            <nav class="crumbs" aria-label="Байршил">
              <a href="/">Нүүр</a>
              <span aria-current="page">{heading}</span>
            </nav>
            <h1 class="big mt-2">{heading}</h1>
            <p class="mt-1 text-ink-muted" data-initial-catalog="true">
              {filteredProducts.length} бараа
              {input.activeCategorySlug?.endsWith("-budget") ? ", 100,000₮ хүртэл" : ""}
            </p>
            <div class="mt-4">
              <props.search />
            </div>
            <nav class="tabs no-scrollbar mt-3" aria-label="Ангилал">
              <a href="/c/all" aria-current={slug === "all" ? "page" : undefined}>
                Бүгд
              </a>
              <For each={catalog.categories} keyed={(cat) => cat.id}>
                {(cat) => (
                  <a
                    href={`/c/${cat().slug}`}
                    aria-current={slug === cat().slug ? "page" : undefined}
                  >
                    {cat().name}
                  </a>
                )}
              </For>
            </nav>
            <details class="mt-1" open={matchedBrand !== undefined}>
              <summary>Брэндээр харах</summary>
              <nav class="brands" aria-label="Брэнд">
                <For each={catalog.brands} keyed={(brand) => brand.id}>
                  {(brand) => (
                    <a
                      href={`/b/${brand().slug}`}
                      aria-current={brand().slug === matchedBrand?.slug ? "page" : undefined}
                    >
                      {brand().name}
                    </a>
                  )}
                </For>
              </nav>
            </details>
            <props.results />
            <div data-initial-catalog="true">
              <Show
                when={filteredProducts.length > 0}
                fallback={
                  <div class="patch mt-8 px-6 py-12 text-center">
                    <p class="text-[19px] font-bold">Одоогоор бараа алга</p>
                    <a class="cloth all" href="/c/all">
                      Бүх бараа
                    </a>
                  </div>
                }
              >
                <div class="grid-shelf mt-6">
                  <For each={pageProducts} keyed={(product) => product.id}>
                    {(product, index) => (
                      <StaticProductCard
                        save={<props.save $key={product().id} slug={product().slug} />}
                        product={product()}
                        priority={index() === 0}
                        eager={index() < 4}
                      />
                    )}
                  </For>
                </div>
              </Show>
              <Show when={pageCount > 1}>
                <nav class="pager" aria-label="Хуудаслалт">
                  <Show when={page > 1}>
                    <a class="cloth" rel="prev" href={`${pageHref(canonicalPath, page - 1)}#shelf`}>
                      Өмнөх
                    </a>
                  </Show>
                  <span aria-current="page">
                    {page} / {pageCount}
                  </span>
                  <Show when={page < pageCount}>
                    <a class="cloth" rel="next" href={`${pageHref(canonicalPath, page + 1)}#shelf`}>
                      Дараах
                    </a>
                  </Show>
                </nav>
              </Show>
              <Show when={input.activeCategorySlug?.endsWith("-budget")}>
                <a class="cloth all" href={`/c/${slug}`}>
                  Бүх үнээр харах
                </a>
              </Show>
            </div>
          </section>
        </Show>
      </main>

      <StaticFooter config={catalog.storeConfig} />
      <props.cartDrawer config={catalog.storeConfig} />
    </div>
  );
}
