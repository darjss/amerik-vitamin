"use server";

import * as Match from "effect/Match";

import type { StoreConfigView, StoreProductCard } from "@amerik/contracts";
import { toCartProductSeed } from "../lib/cart";
import { money } from "@amerik/sdk/format";
import { formatCutoffTime } from "../lib/store-format";
import { ApiClient } from "@amerik/sdk";
import type { Slot } from "@solidjs/web/frames/server";
import { For, Show } from "solid-js";

import { runServerEffect } from "../api/server-rpc";
import { fetchStoreCatalog } from "../api/store-read";
import { SeoHead } from "../components/SeoHead";
import { StaticFooter, StaticProductCard } from "./frame-helpers";
import { isBeforeCutoffNow } from "./server-time";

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
  header: Slot<{ config: StoreConfigView; beforeCutoff: boolean }>;
  search: Slot;
  save: Slot<{ slug: string }>;
  cover: Slot<{ issues: number[] }>;
  help: Slot;
  results: Slot;
  cartDrawer: Slot<{ config: StoreConfigView }>;
};

type CatalogResultsFrameSlots = {
  clearSearch: Slot;
  save: Slot<{ slug: string }>;
};

const d3 = "naturebell-vitamin-d3-k2-5-000-iu-100-mcg-240-softgels-in-coconut-oil";

const double = "naturebell-vitamin-d3-k2-10-000-iu-200-mcg-240-softgels-in-coconut-oil";

const pouch = "micro-ingredients-vitamin-d3-k2-5-000-iu-100-mcg-300-softgels-in-coconut-oil";

const glycinate = "naturebell-magnesium-glycinate-500-mg-240-capsules";

const complex = "naturebell-magnesium-complex-500-mg-300-capsules";

const fish =
  "micro-ingredients-omega-3-fish-oil-4-200-mg-1-200-mg-900-mg-240-softgels-lemon-flavor";

const krill = "naturebell-antarctic-krill-oil-2-000-mg-240-softgels-vanilla-flavor";

const collections = new Map([
  ["all", "Бүх бүтээгдэхүүн"],
  ["adult", "Насанд хүрэгчдэд"],
  ["daily", "Өдөр тутмын витамин"],
  ["immunity", "Дархлаа · C, D, цайр"],
  ["kids-immunity", "Хүүхдийн дархлаа · D3"],
  ["kids-omega", "Хүүхдийн Омега-3"],
  ["collagen", "Коллаген"],
  ["magnesium", "Магни"],
  ["d3-pair", "D3 + K2 · Хэмжээ"],
  ["pack", "D3 + K2 · Савлагаа"],
  ["omega-pair", "Омега-3 · Хоёр сонголт"],
]);

const PAGE_SIZE = 48;

const pageHref = (path: string, page: number) => (page > 1 ? `${path}?page=${page}` : path);

const filterProducts = (
  products: ReadonlyArray<StoreProductCard>,
  activeCategorySlug: string | null | undefined,
  activeBrandSlug: string | null | undefined,
) => {
  const slug = activeCategorySlug?.replace(/-budget$/u, "");

  const byCategory = products.filter((product) => {
    const kids = product.categorySlug === "kids";

    const matches = Match.value(slug).pipe(
      Match.when(
        "immunity",
        () =>
          !kids &&
          /^(?:vitamin-(?:c|d3)|liposomal-vitamin-c|zinc)-/u.test(
            product.slug.slice(product.brandSlug.length + 1),
          ),
      ),
      Match.when("kids-immunity", () => kids && product.slug.includes("-d3-")),
      Match.when("kids-omega", () => kids && product.slug.includes("-omega-")),
      Match.when("adult", () => !kids),
      Match.when("daily", () => product.categorySlug === "vitamins"),
      Match.when("magnesium", () => !kids && product.slug.includes("-magnesium-")),
      Match.when("collagen", () => !kids && product.slug.includes("-collagen-")),
      Match.when("d3-pair", () => [d3, double].includes(product.slug)),
      Match.when("pack", () => [d3, pouch].includes(product.slug)),
      Match.when("omega-pair", () => [fish, krill].includes(product.slug)),
      Match.orElse(() => !slug || slug === "all" || product.categorySlug === slug),
    );

    return matches && (!activeCategorySlug?.endsWith("-budget") || product.price <= 100000);
  });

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
  const catalog = await fetchStoreCatalog();
  const beforeCutoff = isBeforeCutoffNow(catalog.storeConfig);

  const home = !input.activeCategorySlug && !input.activeBrandSlug;
  const slug = input.activeCategorySlug?.replace(/-budget$/u, "");
  const collection = collections.get(slug ?? "");
  const map = new Map(catalog.products.map((p) => [p.slug, p]));

  const issues = [
    [d3, double],
    [glycinate, complex],
    [fish, krill],
  ].flatMap((pair, index) => (pair.every((id) => map.has(id)) ? [index] : []));

  const featured = [
    d3,
    glycinate,
    fish,
    "micro-ingredients-vitamin-b12-methylcobalamin-5-000-mcg-240-chewable-tablets-strawberry-flavor",
    complex,
    krill,
    pouch,
    double,
  ]
    .flatMap((id) => map.get(id) ?? [])
    .filter((p) => p.stock !== 0);

  const filteredProducts = home
    ? [...new Set([...featured, ...catalog.products])].slice(0, 4)
    : filterProducts(catalog.products, input.activeCategorySlug, input.activeBrandSlug);

  const pageCount = Math.max(1, Math.ceil(filteredProducts.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.trunc(input.page ?? 1) || 1), pageCount);
  const pageProducts = filteredProducts.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const packs = [d3, pouch].flatMap((id) => map.get(id) ?? []);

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
        preloadImage={home && issues[0] === 0 ? "/print/d3.avif" : undefined}
        jsonLd={jsonLd}
      />
      <props.header config={catalog.storeConfig} beforeCutoff={beforeCutoff} />

      <main class="edition">
        <Show when={home}>
          <h1>
            <img
              class="mast"
              width="1000"
              height="248"
              src="/print/mast.svg"
              alt="Amerik Vitamin"
            />
          </h1>
          <div class="rule">
            <b>№ 02</b>
            <i />
            Улаанбаатар
            <i />
            Хүргэлт · {money(catalog.storeConfig.deliveryFee)}
          </div>
          <Show when={issues.length}>
            <props.cover issues={issues} />
          </Show>
        </Show>
        <section id="shelf">
          <div class="shelf-title">
            <Show when={home} fallback={<h1>{heading}</h1>}>
              <h2>Лангуун дээр</h2>
            </Show>
            <props.help />
          </div>
          <Show when={!home}>
            <p>
              {filteredProducts.length} бүтээгдэхүүн{" "}
              {input.activeCategorySlug?.endsWith("-budget") ? "· 100,000₮ хүртэл" : ""}
            </p>
          </Show>
          <props.search />
          <nav class="tabs no-scrollbar" aria-label="Ангилал">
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
          <details>
            <summary>Брэндээр үзэх</summary>
            <nav class="brands">
              <For each={catalog.brands} keyed={(brand) => brand.id}>
                {(brand) => <a href={`/b/${brand().slug}`}>{brand().name}</a>}
              </For>
            </nav>
          </details>
          <props.results />

          <div data-initial-catalog="true">
            <Show
              when={filteredProducts.length > 0}
              fallback={
                <div class="mt-8 rounded-2xl border border-line bg-surface px-6 py-12 text-center">
                  <p class="text-[15px] font-semibold text-ink">Илэрц олдсонгүй</p>
                  <p class="mt-1 text-[13px] text-ink-muted">
                    {input.activeCategorySlug?.endsWith("-budget")
                      ? "Энэ ангилалд 100,000₮ хүртэл үнэтэй бараа алга."
                      : "Өөр түлхүүр үг эсвэл ангилал сонгож үзнэ үү."}
                  </p>
                </div>
              }
            >
              <div
                class={
                  home
                    ? "mt-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
                    : "mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4"
                }
              >
                <For each={pageProducts} keyed={(product) => product.id}>
                  {(product, index) => (
                    <StaticProductCard
                      save={<props.save $key={product().id} slug={product().slug} />}
                      product={product()}
                      priority={!home && index() === 0}
                      eager={!home && index() < 4}
                    />
                  )}
                </For>
              </div>
            </Show>
            <Show when={pageCount > 1}>
              <nav class="pager" aria-label="Хуудаслалт">
                <Show when={page > 1}>
                  <a class="all" rel="prev" href={`${pageHref(canonicalPath, page - 1)}#shelf`}>
                    ← Өмнөх
                  </a>
                </Show>
                <span aria-current="page">
                  {page} / {pageCount}
                </span>
                <Show when={page < pageCount}>
                  <a class="all" rel="next" href={`${pageHref(canonicalPath, page + 1)}#shelf`}>
                    Дараах →
                  </a>
                </Show>
              </nav>
            </Show>
            <Show when={home}>
              <a class="all" href="/c/all">
                Бүгдийг үзэх · {catalog.products.length} →
              </a>
            </Show>
            <Show when={input.activeCategorySlug?.endsWith("-budget")}>
              <a class="all" href={`/c/${slug}`}>
                Бүх үнээр харах →
              </a>
            </Show>
          </div>
        </section>
        <Show when={home}>
          <Show when={issues.includes(1)}>
            <section class="story ripped">
              <div class="pair">
                <picture>
                  <source type="image/avif" srcset="/print/glycinate.avif" />
                  <img
                    src="/print/glycinate.webp"
                    width="251"
                    height="470"
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                </picture>
                <picture>
                  <source type="image/avif" srcset="/print/complex.avif" />
                  <img
                    src="/print/complex.webp"
                    width="254"
                    height="470"
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                </picture>
              </div>
              <div>
                <b>01 — МАГНИ</b>
                <h2>Магни гэсэн ч ялгаатай.</h2>
                <p>
                  Хоёр шошгон дээр хоёуланд нь 500 мг гэж бий. Нэг нь 240 капсултай магни глицинат,
                  нөгөө нь 300 капсултай магнийн комплекс.
                </p>
                <a class="stamp" href="/c/magnesium">
                  Магни сонгох　→
                </a>
              </div>
            </section>
          </Show>
          <Show when={packs.length === 2}>
            <section class="story price">
              <div>
                <b>02 — НЭГЖ ҮНЭ</b>
                <h2>60 ширхэг илүү. Хэдээр илүү вэ?</h2>
                <For each={packs}>
                  {(p) => (
                    <p>
                      {p.brandName} · {p.count} ширхэг нь {money(p.price)}. Нэг бүр нь{" "}
                      {money(Math.round(p.price / p.count))}.
                    </p>
                  )}
                </For>
                <a href="/c/pack">Үнэ, хэмжээг зэрэгцүүлж харах →</a>
              </div>
              <div class="pair">
                <picture>
                  <source type="image/avif" srcset="/print/d3.avif" />
                  <img
                    src="/print/d3.webp"
                    width="275"
                    height="490"
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                </picture>
                <picture>
                  <source type="image/avif" srcset="/print/pouch.avif" />
                  <img
                    src="/print/pouch.webp"
                    width="340"
                    height="474"
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                </picture>
              </div>
            </section>
          </Show>
          <section class="story blue">
            <span class="sun-art" aria-hidden="true" />
            <div>
              <h2>Дараа авъя!</h2>
              <p>
                Таалагдсан барааныхаа зүрхэн дээр дараарай. Жагсаалтаа зургаар хадгалаад
                гэрийнхэндээ явуулж болно.
              </p>
              <button type="button" class="stamp" data-list="">
                Миний жагсаалт　→
              </button>
            </div>
          </section>
          <section class="story delivery">
            <h2>Захиалга, хүргэлт</h2>
            <div>
              <details>
                <summary>Хүргэлт хэзээ ирэх вэ?</summary>
                {formatCutoffTime(catalog.storeConfig)} цагаас өмнө захиалбал өнөөдөр, түүнээс хойш
                захиалбал маргааш хүргэнэ. Хүргэлт {money(catalog.storeConfig.deliveryFee)}.
              </details>
              <details>
                <summary>Орон нутаг руу илгээх үү?</summary>Аймаг, сум руу замын унаагаар илгээнэ.
                Унааны зардлыг хүлээн авагч төлнө.
              </details>
              <a href="/order-tracking">Захиалгаа хянах ↗</a>
              <a href="/faq">Бусад асуулт ↗</a>
            </div>
          </section>
        </Show>
      </main>

      <StaticFooter config={catalog.storeConfig} />
      <props.cartDrawer config={catalog.storeConfig} />
    </div>
  );
}
