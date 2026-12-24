"use server";

import * as Match from "effect/Match";

import type { StoreCatalog, StoreConfigView, StoreProductCard } from "@amerik/contracts";
import { toCartProductSeed } from "../lib/cart";
import type { ShelfSort } from "../lib/collections";
import {
  ALL_BRANDS,
  COLLECTION_NAMES,
  inCollection,
  NO_SUCH_SHELF,
  POPULAR_SLUGS,
  RULED_SHELVES,
  shelfKinds,
  SHELF_SORTS,
  sortShelf,
  TYPE_ROWS,
} from "../lib/collections";
import { ApiClient } from "@amerik/sdk";
import { getRequestEvent } from "@solidjs/web";
import type { Slot } from "@solidjs/web/frames/server";
import { For, Show } from "solid-js";

import { runServerEffect } from "../api/server-rpc";
import { fetchStoreCatalog } from "../api/store-read";
import { SeoHead } from "../components/SeoHead";
import type { FinderPriority } from "../lib/finder";
import { FINDER_TOPICS } from "../lib/finder";
import { FRAME_CACHE_CONTROL, HOME_SHARE_IMAGE, SITE_ORIGIN } from "../lib/seo";
import { shelfShareImage } from "../lib/share-image";
import { supply } from "../lib/store-format";
import { applyResponseStatus, StaticFooter, StaticProductCard } from "./frame-helpers";
import { ButtonLink } from "../ui/Button";
import { Crumbs } from "../ui/Crumbs";
import { ChipLink } from "../ui/Form";
import { Patch } from "../ui/Patch";
import { Heading } from "../ui/Text";

export type CatalogFrameInput = {
  readonly activeCategorySlug?: string | null;
  readonly activeBrandSlug?: string | null;
  readonly page?: number;
  readonly sort?: string | null;
};

export type CatalogResultsFrameInput = {
  readonly activeCategorySlug?: string | null;
  readonly activeBrandSlug?: string | null;
  readonly searchQuery: string;
};

type CatalogFrameSlots = {
  header: Slot;
  unpaid: Slot;
  search: Slot;
  help: Slot;
  results: Slot;
  cartDrawer: Slot<{ config?: StoreConfigView }>;
};

type CatalogResultsFrameSlots = {
  clearSearch: Slot;
};

const PAGE_SIZE = 48;

const pageHref = (path: string, page: number, sort?: ShelfSort) => {
  const asked = [sort ? `sort=${sort}` : [], page > 1 ? `page=${page}` : []].flat();

  return asked.length > 0 ? `${path}?${asked.join("&")}` : path;
};

function SortChoices(props: { path: string; sort: ShelfSort }) {
  return (
    <nav class="flex gap-3.5 text-sm font-semibold" aria-label="Эрэмбэ">
      <For each={SHELF_SORTS} keyed={false}>
        {(choice) => (
          <a
            href={pageHref(props.path, 1, choice().sort)}
            class={[
              "py-2",
              choice().sort === props.sort
                ? "text-accent underline decoration-dashed decoration-2 underline-offset-4"
                : "",
            ]}
            aria-current={choice().sort === props.sort ? "page" : undefined}
          >
            {choice().label}
          </a>
        )}
      </For>
    </nav>
  );
}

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
        <Patch pad="roomy" class="mt-8">
          <p class="text-lg font-bold">Олдсонгүй</p>
          <p class="mt-1 text-ink-muted">Өөр үгээр хайж үзээрэй.</p>
          <Show when={trimmed.length > 0}>
            <props.clearSearch />
          </Show>
        </Patch>
      }
    >
      <div class="mt-6 grid grid-cols-2 gap-x-3.5 gap-y-6.5 md:grid-cols-4 md:gap-x-6 md:gap-y-8.5">
        <For each={filteredProducts} keyed={(product) => product.id}>
          {(product, index) => (
            <StaticProductCard product={product()} priority={index() === 0} eager={index() < 4} />
          )}
        </For>
      </div>
    </Show>
  );
}

const cacheWithCatalog = () => {
  const headers = getRequestEvent()?.response.headers;

  headers?.set("Cache-Tag", "catalog");
  headers?.set("Cache-Control", FRAME_CACHE_CONTROL);
};

const brandsFrame = async (catalog: StoreCatalog) => {
  const { BrandsPage } = await import("./brands");
  cacheWithCatalog();

  return (props: CatalogFrameSlots) => (
    <BrandsPage
      catalog={catalog}
      header={<props.header />}
      cartDrawer={<props.cartDrawer config={catalog.storeConfig} />}
    />
  );
};

const shelfFrame = async (input: CatalogFrameInput, catalog: StoreCatalog) => {
  const [sections, { GuideText, GuideTop, SHELF_GUIDES }] = await Promise.all([
    import("./home-sections"),
    import("./shelf-guide"),
  ]);

  cacheWithCatalog();

  const { HomeBand, HomeHero, HomeJourney, HomeKinds, HomeLineup, HomePairs, HomeQuestions } =
    sections;

  const home = !input.activeCategorySlug && !input.activeBrandSlug;
  const sort = SHELF_SORTS.find((choice) => choice.sort === input.sort)?.sort;
  const slug = input.activeCategorySlug?.replace(/-budget$/u, "");
  const collection = COLLECTION_NAMES.get(slug ?? "");
  const shelfLine = RULED_SHELVES.get(slug ?? "")?.line;
  const map = new Map(catalog.products.map((p) => [p.slug, p]));

  const featured = POPULAR_SLUGS.flatMap((id) => map.get(id) ?? []).filter((p) => p.stock !== 0);

  const filteredProducts = home
    ? sections.homeShelf(catalog.products)
    : sortShelf(
        filterProducts(catalog.products, input.activeCategorySlug, input.activeBrandSlug),
        sort,
      );

  const pageCount = Math.max(1, Math.ceil(filteredProducts.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.trunc(input.page ?? 1) || 1), pageCount);
  const pageProducts = filteredProducts.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const cap = input.activeCategorySlug?.endsWith("-budget") ? "-budget" : "";
  const capText = cap ? ", 100,000₮ хүртэл" : "";

  const typeRow = TYPE_ROWS.find((row) =>
    [...row.shelves, ...row.types.map((type) => type.slug)].some((shelf) => shelf === slug),
  );

  const parentShelf = typeRow?.shelves[0];

  const parentName =
    COLLECTION_NAMES.get(parentShelf ?? "") ??
    catalog.categories.find((category) => category.slug === parentShelf)?.name;

  const chips = typeRow
    ? [
        { slug: parentShelf ?? "", label: "Бүгд" },
        ...typeRow.types.filter(
          (type) => filterProducts(catalog.products, `${type.slug}${cap}`, null).length > 0,
        ),
      ]
    : [
        { slug: "all", label: "Бүгд" },
        ...catalog.categories.map((category) => ({ slug: category.slug, label: category.name })),
      ];

  const kinds = sort || pageCount > 1 ? [] : shelfKinds(slug ?? "", pageProducts);
  const groups = kinds.length > 0 ? kinds : [{ name: "", line: "", products: pageProducts }];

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
      ? `${heading}${capText} — Amerik Vitamin`
      : "Amerik Vitamin — АНУ-аас импортлосон витамин, эрдэс бодис";

  const guide = page === 1 && !sort ? SHELF_GUIDES.get(input.activeCategorySlug ?? "") : undefined;

  const seoTitle = page > 1 ? `${baseTitle} · ${page}-р хуудас` : baseTitle;

  const seoDescription = guide
    ? guide.seoDescription
    : shelfLine
      ? `${heading}: ${shelfLine.replace(/\.$/u, "")}. АНУ-аас импортлосон витамин, эрдэс бодис.`
      : matchedCategory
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
    groups.flatMap((group) => group.products),
  );

  const shareImage = home
    ? HOME_SHARE_IMAGE
    : shelfShareImage(
        new URL(getRequestEvent()?.request.url ?? SITE_ORIGIN).origin,
        heading,
        [...new Set([...featured, ...pageProducts])].filter(
          (product) => product.stock !== 0 && pageProducts.includes(product),
        ),
      );

  return (props: CatalogFrameSlots) => (
    <div class="flex min-h-dvh flex-col">
      <SeoHead
        title={guide?.seoTitle ?? seoTitle}
        description={seoDescription}
        canonical={pageHref(canonicalPath, page)}
        image={shareImage}
        imageAlt={home ? undefined : `${heading} — Amerik Vitamin`}
        preloadHero={home}
        jsonLd={jsonLd}
      />
      <props.header />

      <main class="flex-1 overflow-x-clip">
        <Show when={home}>
          <HomeHero products={catalog.products}>
            <props.unpaid />
          </HomeHero>
          <HomeKinds help={<props.help />} />
          <section class="mx-auto mt-14 max-w-shell px-4">
            <Heading size="display">Онцлох бараа</Heading>
            <div class="mt-6 grid grid-cols-2 gap-x-3.5 gap-y-6.5 md:grid-cols-4 md:gap-x-6 md:gap-y-8.5">
              <For each={pageProducts} keyed={(product) => product.id}>
                {(product) => <StaticProductCard product={product()} />}
              </For>
            </div>
            <ButtonLink fit href="/c/all">
              Бүх {catalog.products.length} барааг харах
            </ButtonLink>
          </section>
          <HomeBand total={catalog.products.length} />
          <HomeLineup products={catalog.products} />
          <HomeJourney />
          <HomePairs />
          <HomeQuestions config={catalog.storeConfig} />
        </Show>
        <Show when={!home}>
          <section id="shelf" class="mx-auto max-w-shell px-4 pt-5">
            <Crumbs
              links={[
                { href: "/", label: "Нүүр" },
                ...(parentShelf && parentName && parentShelf !== slug
                  ? [{ href: `/c/${parentShelf}${cap}`, label: parentName }]
                  : []),
              ]}
              current={heading}
            />
            <Heading as="h1" size="display" class="mt-2">
              {heading}
            </Heading>
            <Show when={shelfLine}>
              <p class="mt-1 text-md font-medium">{shelfLine}</p>
            </Show>
            <div
              class="mt-1 flex items-center justify-between gap-3 text-ink-muted"
              data-initial-catalog="true"
            >
              <span>
                {filteredProducts.length} бараа
                {capText}
              </span>
              <Show when={filteredProducts.length > 2}>
                <SortChoices path={canonicalPath} sort={sort} />
              </Show>
            </div>
            <div class="mt-4">
              <props.search />
            </div>
            <Show
              when={guide}
              fallback={
                <nav
                  class="no-scrollbar mt-3 flex gap-2 overflow-x-auto px-0.5 py-2.5"
                  aria-label={typeRow ? "Төрөл" : "Ангилал"}
                >
                  <For each={chips} keyed={(chip) => chip.slug}>
                    {(chip) => (
                      <ChipLink
                        href={pageHref(`/c/${chip().slug}${cap}`, 1, sort)}
                        current={slug === chip().slug}
                      >
                        {chip().label}
                      </ChipLink>
                    )}
                  </For>
                </nav>
              }
            >
              {(found) => (
                <div data-initial-catalog="true">
                  <GuideTop guide={found()} types={chips.slice(1)} products={catalog.products} />
                </div>
              )}
            </Show>
            <details class="mt-1" open={matchedBrand !== undefined}>
              <summary class="font-semibold">Брэндээр харах</summary>
              <nav class="flex flex-wrap gap-2 px-0.5 py-2.5" aria-label="Брэнд">
                <For each={catalog.brands} keyed={(brand) => brand.id}>
                  {(brand) => (
                    <ChipLink
                      href={`/b/${brand().slug}`}
                      current={brand().slug === matchedBrand?.slug}
                    >
                      {brand().name}
                    </ChipLink>
                  )}
                </For>
              </nav>
            </details>
            <props.results />
            <div data-initial-catalog="true">
              <Show
                when={filteredProducts.length > 0}
                fallback={
                  <Patch pad="roomy" class="mt-8">
                    <p class="text-lg font-bold">Одоогоор бараа алга</p>
                    <ButtonLink fit href="/c/all">
                      Бүх бараа
                    </ButtonLink>
                  </Patch>
                }
              >
                <For each={groups} keyed={false}>
                  {(group, groupIndex) => (
                    <section>
                      <Show when={group().name}>
                        <Heading class="mt-8">{group().name}</Heading>
                        <p class="mt-1 text-ink-muted">{group().line}</p>
                      </Show>
                      <div class="mt-6 grid grid-cols-2 gap-x-3.5 gap-y-6.5 md:grid-cols-4 md:gap-x-6 md:gap-y-8.5">
                        <For each={group().products} keyed={(product) => product.id}>
                          {(product, index) => (
                            <StaticProductCard
                              product={product()}
                              priority={groupIndex + index() === 0}
                              eager={groupIndex === 0 && index() < 4}
                            />
                          )}
                        </For>
                      </div>
                    </section>
                  )}
                </For>
              </Show>
              <Show when={pageCount > 1}>
                <nav
                  class="mt-7 flex items-center justify-center gap-4 font-bold"
                  aria-label="Хуудаслалт"
                >
                  <Show when={page > 1}>
                    <ButtonLink
                      rel="prev"
                      href={`${pageHref(canonicalPath, page - 1, sort)}#shelf`}
                    >
                      Өмнөх
                    </ButtonLink>
                  </Show>
                  <span aria-current="page">
                    {page} / {pageCount}
                  </span>
                  <Show when={page < pageCount}>
                    <ButtonLink
                      rel="next"
                      href={`${pageHref(canonicalPath, page + 1, sort)}#shelf`}
                    >
                      Дараах
                    </ButtonLink>
                  </Show>
                </nav>
              </Show>
              <Show when={input.activeCategorySlug?.endsWith("-budget")}>
                <ButtonLink fit href={`/c/${slug}`}>
                  Бүх үнээр харах
                </ButtonLink>
              </Show>
              <Show when={guide}>
                {(found) => <GuideText guide={found()} products={catalog.products} />}
              </Show>
            </div>
          </section>
        </Show>
      </main>

      <StaticFooter config={catalog.storeConfig} />
      <props.cartDrawer config={catalog.storeConfig} />
    </div>
  );
};

const missingFrame = async (input: CatalogFrameInput, catalog: StoreCatalog | undefined) => {
  applyResponseStatus(404);
  const { NotFoundPage } = await import("./not-found");

  const title =
    input.activeCategorySlug === NO_SUCH_SHELF
      ? "Ийм хуудас алга"
      : input.activeBrandSlug
        ? "Ийм брэнд алга"
        : "Ийм ангилал алга";

  return (props: CatalogFrameSlots) => (
    <NotFoundPage
      title={title}
      catalog={catalog}
      header={<props.header />}
      cartDrawer={<props.cartDrawer config={catalog?.storeConfig} />}
    />
  );
};

const isShelf = (input: CatalogFrameInput, catalog: StoreCatalog) => {
  const slug = input.activeCategorySlug?.replace(/-budget$/u, "");

  return (
    (slug === undefined ||
      COLLECTION_NAMES.has(slug) ||
      catalog.categories.some((category) => category.slug === slug)) &&
    (input.activeBrandSlug == null ||
      catalog.brands.some((brand) => brand.slug === input.activeBrandSlug))
  );
};

const unmatchedFrame = async (input: CatalogFrameInput) =>
  missingFrame(
    input,
    await fetchStoreCatalog().catch((error) => {
      console.warn("Missing page rendered without popular products", { error });

      return undefined;
    }),
  );

const knownFrame = async (input: CatalogFrameInput) => {
  const catalog = await fetchStoreCatalog();

  return input.activeBrandSlug === ALL_BRANDS
    ? await brandsFrame(catalog)
    : isShelf(input, catalog)
      ? await shelfFrame(input, catalog)
      : await missingFrame(input, catalog);
};

export async function catalogFrame(input: CatalogFrameInput) {
  return input.activeCategorySlug === NO_SUCH_SHELF
    ? await unmatchedFrame(input)
    : await knownFrame(input);
}
