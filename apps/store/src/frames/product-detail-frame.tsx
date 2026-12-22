"use server";

import type { ProductLabel, StoreConfigView, StoreProductDetail } from "@amerik/contracts";
import { money } from "@amerik/sdk/format";
import { getRequestEvent } from "@solidjs/web";
import type { Slot } from "@solidjs/web/frames/server";
import * as Exit from "effect/Exit";
import * as Match from "effect/Match";
import { For, Show } from "solid-js";

import { fetchStoreProduct } from "../api/store-read";
import { SeoHead } from "../components/SeoHead";
import type { CartProductSeed } from "../lib/cart";
import { toCartProductSeed } from "../lib/cart";
import { REDIRECT_CACHE_CONTROL } from "../lib/seo";
import { formText, productStockState, stockLabel } from "../lib/store-format";
import { StaticFooter, StaticProductCard } from "./frame-helpers";
import { isBeforeCutoffNow } from "./server-time";

type ProductDetailFrameSlots = {
  header: Slot<{ config: StoreConfigView; beforeCutoff: boolean }>;
  gallery: Slot<{ images: ReadonlyArray<string>; alt: string; nameMn: string }>;
  buyBox: Slot<{ product: StoreProductDetail; config: StoreConfigView }>;
  cardAction: Slot<{ product: CartProductSeed }>;
  cartDrawer: Slot<{ config: StoreConfigView }>;
  redirect: Slot<{ targetSlug: string }>;
  notFound: Slot;
};

const buildProductJsonLd = (product: StoreProductDetail) =>
  JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.nameMn,
    alternateName: product.name,
    brand: { "@type": "Brand", name: product.brandName },
    image: product.images,
    gtin: product.gtin ?? undefined,
    offers: {
      "@type": "Offer",
      priceCurrency: "MNT",
      price: product.price,
      availability:
        product.stock !== null && product.stock <= 0
          ? "https://schema.org/OutOfStock"
          : "https://schema.org/InStock",
      url: `https://amerikvitamin.mn/p/${product.slug}`,
    },
  });

function ProductFacts(props: { product: StoreProductDetail }) {
  const rows = () =>
    [
      ["Брэнд", props.product.brandName],
      ["Ангилал", props.product.categoryName],
      ["Хэлбэр", formText[props.product.form]],
      ["Тун", props.product.potency],
      ["Ширхэг", `${props.product.count}`],
      [
        "Нэг удаагийн хэмжээ",
        props.product.servingSize === null ? null : `${props.product.servingSize} ш`,
      ],
      ["Хэдэн удаа", props.product.servings === null ? null : `${props.product.servings}`],
      ["Өдөрт", props.product.dailyUnits === null ? null : `${props.product.dailyUnits} ш`],
      ["Амт", props.product.flavor],
      ["Бар код", props.product.gtin],
    ].flatMap(([label, value]) => (value ? [{ label, value }] : []));

  return (
    <section class="rounded-2xl border border-line bg-surface p-5">
      <h2 class="text-[15px] font-bold text-ink">Үндсэн мэдээлэл</h2>
      <dl class="mt-3 divide-y divide-line/80 text-[13.5px]">
        <For each={rows()} keyed={(row) => row.label}>
          {(row) => (
            <div class="flex items-center justify-between gap-4 py-2.5">
              <dt class="text-ink-muted">{row().label}</dt>
              <dd class="text-right font-medium text-ink">{row().value}</dd>
            </div>
          )}
        </For>
      </dl>
    </section>
  );
}

function LabelSection(props: { label: ProductLabel }) {
  return (
    <section class="rounded-2xl border border-line bg-surface p-5">
      <h2 class="text-[15px] font-bold text-ink">Найрлага</h2>
      <p class="mt-1 text-[13px] text-ink-muted">Нэг удаагийн хэмжээ: {props.label.servingSize}</p>

      <Show when={props.label.facts.length > 0}>
        <div class="mt-3 overflow-x-auto">
          <table class="w-full border-collapse text-[13.5px] tabular-nums">
            <thead class="border-b border-line text-[12px] text-ink-muted">
              <tr>
                <th class="py-2 text-left font-medium">Найрлага</th>
                <th class="py-2 text-right font-medium">Хэмжээ</th>
                <th class="py-2 pl-3 text-right font-medium">%DV</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-line/70">
              <For each={props.label.facts} keyed={false}>
                {(fact) => (
                  <tr>
                    <td class="py-2 pr-3 text-ink">{fact().name}</td>
                    <td class="py-2 text-right font-semibold text-ink">{fact().amount}</td>
                    <td class="py-2 pl-3 text-right text-ink-muted">{fact().dailyValue ?? "—"}</td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
      </Show>

      <Show when={props.label.otherIngredients.length > 0}>
        <div class="mt-4">
          <h3 class="text-[12.5px] font-semibold text-ink">Бусад найрлага</h3>
          <p class="mt-1 text-[13px] text-ink-muted">{props.label.otherIngredients.join(", ")}</p>
        </div>
      </Show>

      <Show when={props.label.allergens.length > 0}>
        <div class="mt-3">
          <h3 class="text-[12.5px] font-semibold text-ink">Харшил үүсгэгч</h3>
          <p class="mt-1 text-[13px] text-ink-muted">{props.label.allergens.join(", ")}</p>
        </div>
      </Show>

      <Show when={props.label.suggestedUse}>
        {(use) => (
          <div class="mt-3">
            <h3 class="text-[12.5px] font-semibold text-ink">Хэрэглэх заавар</h3>
            <p class="mt-1 text-[13px] text-ink-muted">{use()}</p>
          </div>
        )}
      </Show>

      <Show when={props.label.warnings}>
        {(warn) => (
          <div class="mt-3">
            <h3 class="text-[12.5px] font-semibold text-ink">Анхааруулга</h3>
            <p class="mt-1 text-[13px] text-ink-muted">{warn()}</p>
          </div>
        )}
      </Show>
    </section>
  );
}

const applyResponseStatus = (status: number, location?: string) => {
  const event = getRequestEvent();

  const _applied = event
    ? ((event.response.status = status),
      location
        ? (event.response.headers.set("Location", location),
          event.response.headers.set("Cache-Control", REDIRECT_CACHE_CONTROL))
        : undefined)
    : undefined;
};

export async function productDetailFrame(slug: string) {
  const exit = await fetchStoreProduct(slug);

  return Exit.isFailure(exit)
    ? (() => {
        applyResponseStatus(404);

        return (props: ProductDetailFrameSlots) => <props.notFound />;
      })()
    : Match.value(exit.value).pipe(
        Match.tag("Redirect", (r) => {
          applyResponseStatus(301, `/p/${r.targetSlug}`);

          return (props: ProductDetailFrameSlots) => <props.redirect targetSlug={r.targetSlug} />;
        }),
        Match.tag("Product", async (data) => {
          const { product, twins, storeConfig } = data;
          const beforeCutoff = isBeforeCutoffNow(storeConfig);
          const stockState = productStockState(product.stock);
          const outOfStock = stockState === "out";

          const dailyCost =
            product.dailyUnits !== null && product.dailyUnits > 0
              ? Math.round(product.price / (product.count / product.dailyUnits))
              : undefined;

          const jsonLd = buildProductJsonLd(product);

          return (props: ProductDetailFrameSlots) => (
            <div class="flex min-h-dvh flex-col bg-canvas">
              <SeoHead
                title={`${product.nameMn} — ${product.brandName} | Amerik Vitamin`}
                description={`${product.brandName} ${product.name}. ${product.count} ш ${formText[product.form]}. ${money(product.price)}.`}
                canonical={`/p/${product.slug}`}
                ogType="product"
                image={product.images[0]}
                imageAlt={`${product.brandName} ${product.name}`}
                jsonLd={jsonLd}
              />
              <props.header config={storeConfig} beforeCutoff={beforeCutoff} />

              <main class="mx-auto w-full max-w-6xl flex-1 px-4 pb-12 pt-5 sm:px-6 sm:pt-8">
                <nav class="mb-5 flex flex-wrap items-center gap-1.5 text-[12.5px] text-ink-muted">
                  <a href="/" class="no-underline hover:text-ink">
                    Нүүр
                  </a>
                  <span>/</span>
                  <a href={`/c/${product.categorySlug}`} class="no-underline hover:text-ink">
                    {product.categoryName}
                  </a>
                  <span>/</span>
                  <a href={`/b/${product.brandSlug}`} class="no-underline hover:text-ink">
                    {product.brandName}
                  </a>
                </nav>

                <div class="grid gap-8 lg:grid-cols-[minmax(0,1fr)_420px]">
                  <props.gallery
                    images={product.images}
                    alt={`${product.brandName} ${product.name}`}
                    nameMn={product.nameMn}
                  />

                  <div class="flex flex-col gap-5">
                    <div>
                      <a
                        href={`/b/${product.brandSlug}`}
                        class="text-[12px] font-bold uppercase tracking-wider text-ink-muted no-underline hover:text-ink"
                      >
                        {product.brandName}
                      </a>
                      <h1 class="mt-1 text-[24px] font-bold leading-tight tracking-tight text-ink sm:text-[28px]">
                        {product.nameMn}
                      </h1>
                      <p class="mt-1 text-[14px] text-ink-muted">{product.name}</p>

                      <div class="mt-3 flex flex-wrap items-center gap-2.5">
                        <span class="text-[28px] font-bold tabular-nums tracking-tight text-ink">
                          {money(product.price)}
                        </span>
                        <span
                          class={Match.value(stockState).pipe(
                            Match.when(
                              "out",
                              () =>
                                "inline-flex items-center gap-1.5 rounded-full border border-danger/25 bg-danger-soft px-2.5 py-1 text-[12px] font-semibold text-danger",
                            ),
                            Match.when(
                              "low",
                              () =>
                                "inline-flex items-center gap-1.5 rounded-full border border-warn/25 bg-warn-soft px-2.5 py-1 text-[12px] font-semibold text-warn",
                            ),
                            Match.when(
                              "in",
                              () =>
                                "inline-flex items-center gap-1.5 rounded-full border border-accent/25 bg-accent-soft px-2.5 py-1 text-[12px] font-semibold text-accent",
                            ),
                            Match.exhaustive,
                          )}
                        >
                          <span class="h-1.5 w-1.5 rounded-full bg-current" />
                          {stockLabel(product.stock)}
                        </span>
                      </div>

                      <div class="mt-4 grid grid-cols-2 gap-2 text-[12.5px]">
                        <div class="rounded-xl border border-line bg-surface px-3 py-2">
                          <div class="text-[11px] text-ink-muted">Гарал үүсэл</div>
                          <div class="font-semibold text-ink">АНУ-аас шууд</div>
                        </div>
                        <div class="rounded-xl border border-line bg-surface px-3 py-2">
                          <div class="text-[11px] text-ink-muted">Хэмжээ</div>
                          <div class="font-semibold text-ink">
                            {product.count} ш · {formText[product.form]}
                          </div>
                        </div>
                        <Show when={dailyCost !== undefined}>
                          <div class="rounded-xl border border-line bg-surface px-3 py-2">
                            <div class="text-[11px] text-ink-muted">Өдрийн өртөг</div>
                            <div class="font-semibold tabular-nums text-ink">
                              {money(dailyCost ?? 0)}/өдөр
                            </div>
                          </div>
                        </Show>
                        <div class="rounded-xl border border-line bg-surface px-3 py-2">
                          <div class="text-[11px] text-ink-muted">Хүргэлт</div>
                          <div class="font-semibold tabular-nums text-ink">
                            {money(storeConfig.deliveryFee)}
                          </div>
                        </div>
                      </div>
                    </div>

                    <props.buyBox product={product} config={storeConfig} />
                  </div>
                </div>

                <Show when={outOfStock && twins.length > 0}>
                  <section class="mt-10">
                    <h2 class="text-[19px] font-bold tracking-tight text-ink">
                      Төстэй бүтээгдэхүүн
                    </h2>
                    <p class="mt-1 text-[13px] text-ink-muted">
                      Одоогоор бэлэн байгаа ижил төрлийн бүтээгдэхүүнүүд.
                    </p>
                    <div class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
                      <For each={twins} keyed={(twin) => twin.id}>
                        {(twin) => (
                          <StaticProductCard product={twin()}>
                            <props.cardAction
                              $key={twin().id}
                              product={toCartProductSeed(twin())}
                            />
                          </StaticProductCard>
                        )}
                      </For>
                    </div>
                  </section>
                </Show>

                <div class="mt-10 grid gap-5 lg:grid-cols-2">
                  <ProductFacts product={product} />
                  <Show when={product.label}>{(label) => <LabelSection label={label()} />}</Show>
                </div>

                <Show when={product.description}>
                  {(description) => (
                    <section class="mt-5 rounded-2xl border border-line bg-surface p-5">
                      <h2 class="text-[15px] font-bold text-ink">Тайлбар</h2>
                      <div class="mt-2.5 space-y-2 text-[14px] leading-relaxed text-ink-muted">
                        <For each={description().split(/\n+/u)} keyed={false}>
                          {(paragraph) => <p>{paragraph()}</p>}
                        </For>
                      </div>
                    </section>
                  )}
                </Show>

                <Show when={!outOfStock && twins.length > 0}>
                  <section class="mt-10">
                    <h2 class="text-[19px] font-bold tracking-tight text-ink">
                      Төстэй бүтээгдэхүүн
                    </h2>
                    <div class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
                      <For each={twins} keyed={(twin) => twin.id}>
                        {(twin) => (
                          <StaticProductCard product={twin()}>
                            <props.cardAction
                              $key={twin().id}
                              product={toCartProductSeed(twin())}
                            />
                          </StaticProductCard>
                        )}
                      </For>
                    </div>
                  </section>
                </Show>
              </main>

              <StaticFooter config={storeConfig} />
              <props.cartDrawer config={storeConfig} />
            </div>
          );
        }),
        Match.exhaustive,
      );
}
