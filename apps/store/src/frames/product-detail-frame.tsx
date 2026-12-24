"use server";

import type { StoreCatalog, StoreConfigView, StoreProductDetail } from "@amerik/contracts";
import { money } from "@amerik/sdk/format";
import { getRequestEvent } from "@solidjs/web";
import type { Slot } from "@solidjs/web/frames/server";
import * as Cause from "effect/Cause";
import * as Exit from "effect/Exit";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import { For, Show } from "solid-js";

import { fetchStoreCatalog, fetchStoreProduct } from "../api/store-read";
import { SeoHead } from "../components/SeoHead";
import { FRAME_CACHE_CONTROL, SITE_ORIGIN } from "../lib/seo";
import { closestInStock } from "../lib/relatives";
import { productShareImage } from "../lib/share-image";
import { countText, formText, nameParts, productStockState, stockLabel } from "../lib/store-format";
import { applyResponseStatus, StaticFooter, StaticProductCard } from "./frame-helpers";
import { Crumbs } from "../ui/Crumbs";
import { Heading } from "../ui/Text";

type ProductDetailFrameSlots = {
  header: Slot;
  gallery: Slot<{ images: ReadonlyArray<string>; alt: string }>;
  buyBox: Slot<{ product: StoreProductDetail; config: StoreConfigView }>;
  cartDrawer: Slot<{ config: StoreConfigView }>;
  redirect: Slot<{ targetSlug: string }>;
  notFound: Slot;
  failed: Slot;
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

const missingProduct = async (catalog: StoreCatalog | undefined) => {
  applyResponseStatus(404);
  const { NotFoundPage } = await import("./not-found");

  return (props: ProductDetailFrameSlots) => (
    <Show when={catalog} fallback={<props.notFound />}>
      {(found) => (
        <NotFoundPage
          title="Ийм бараа алга"
          catalog={found()}
          header={<props.header />}
          cartDrawer={<props.cartDrawer config={found().storeConfig} />}
        />
      )}
    </Show>
  );
};

const failedProduct = (slug: string, cause: Cause.Cause<unknown>) => {
  console.error("Product page failed", { slug, cause: Cause.pretty(cause) });
  applyResponseStatus(503);
  getRequestEvent()?.response.headers.set("Cache-Control", "no-store");

  return (props: ProductDetailFrameSlots) => <props.failed />;
};

const isMissing = Exit.match({
  onFailure: (cause: Cause.Cause<unknown>) =>
    Option.exists(Cause.findErrorOption(cause), Predicate.isTagged("StoreProductNotFound")),
  onSuccess: () => false,
});

export async function productDetailFrame(slug: string) {
  const [sections, { SoldOutTop }, exit, catalog] = await Promise.all([
    import("./product-sections"),
    import("./sold-out"),
    fetchStoreProduct(slug).catch((error) => Exit.die(error)),
    fetchStoreCatalog().catch((error) => {
      console.warn("Product page rendered without catalog siblings", { slug, error });

      return undefined;
    }),
  ]);

  const {
    DeliveryBox,
    Description,
    KeyFacts,
    LabelFacts,
    LabelNotes,
    SiblingTable,
    siblingsOf,
    Specs,
  } = sections;

  return Exit.isFailure(exit)
    ? isMissing(exit)
      ? await missingProduct(catalog)
      : failedProduct(slug, exit.cause)
    : Match.value(exit.value).pipe(
        Match.tag("Redirect", (r) => {
          applyResponseStatus(301, `/p/${r.targetSlug}`);

          return (props: ProductDetailFrameSlots) => <props.redirect targetSlug={r.targetSlug} />;
        }),
        Match.tag("Product", (data) => {
          const { product, storeConfig } = data;

          const headers = catalog ? getRequestEvent()?.response.headers : undefined;

          headers?.set("Cache-Tag", `catalog,product:${product.slug}`);
          headers?.set("Cache-Control", FRAME_CACHE_CONTROL);

          const stockState = productStockState(product.stock);
          const title = nameParts(product);

          const match =
            stockState === "out" ? closestInStock(product, catalog?.products ?? []) : undefined;

          const siblings = siblingsOf(product, catalog?.products ?? []);
          const compared = new Set(siblings.rows.map((row) => row.id));

          const more = (catalog?.products ?? [])
            .filter(
              (other) =>
                other.categoryId === product.categoryId &&
                other.stock !== 0 &&
                !compared.has(other.id),
            )
            .slice(0, 4);

          const jsonLd = buildProductJsonLd(product);

          const shareImage = productShareImage(
            new URL(getRequestEvent()?.request.url ?? SITE_ORIGIN).origin,
            product,
          );

          return (props: ProductDetailFrameSlots) => (
            <div class="flex min-h-dvh flex-col">
              <SeoHead
                title={`${product.nameMn} — ${product.brandName} | Amerik Vitamin`}
                description={`${product.brandName} ${product.name}. ${countText(product)} ${formText[product.form]}.`}
                canonical={`/p/${product.slug}`}
                image={shareImage}
                imageAlt={`${product.brandName} ${product.name}`}
                product={{
                  brand: product.brandName,
                  price: product.price,
                  inStock: stockState !== "out",
                }}
                jsonLd={jsonLd}
              />
              <props.header />

              <main class="mx-auto w-full max-w-shell flex-1 px-4 pt-2 pb-6">
                <Crumbs
                  links={[
                    { href: "/", label: "Нүүр" },
                    { href: `/c/${product.categorySlug}`, label: product.categoryName },
                    { href: `/b/${product.brandSlug}`, label: product.brandName },
                  ]}
                />

                <Show
                  when={match}
                  fallback={
                    <div class="mt-2 grid gap-4 lg:grid-cols-[minmax(0,1fr)_460px] lg:gap-12">
                      <props.gallery
                        images={product.images}
                        alt={`${product.brandName} ${product.name}`}
                      />

                      <div class="space-y-3">
                        <div>
                          <a
                            href={`/b/${product.brandSlug}`}
                            class="text-sm font-semibold text-ink-muted"
                          >
                            {product.brandName}
                          </a>
                          <Heading as="h1" class="mt-1">
                            {title.name}
                            <span class="block text-base font-medium leading-snug tracking-normal text-ink-muted">
                              {[title.count, title.variant].filter(Boolean).join(", ")}
                            </span>
                          </Heading>
                          <p
                            class={[
                              "mt-3 flex items-baseline justify-between gap-3",
                              stockState === "out" ? "" : "max-md:hidden",
                            ]}
                          >
                            <b class="text-3xl font-black leading-none tracking-tight tabular-nums">
                              {money(product.price)}
                            </b>
                            <Show when={stockState === "out"}>
                              <span class="font-semibold text-accent">
                                {stockLabel(product.stock)}
                              </span>
                            </Show>
                          </p>
                        </div>
                        <KeyFacts product={product} />
                        <props.buyBox product={product} config={storeConfig} />
                        <DeliveryBox config={storeConfig} />
                      </div>
                    </div>
                  }
                >
                  {(found) => (
                    <SoldOutTop product={product} match={found()} config={storeConfig}>
                      <props.buyBox product={product} config={storeConfig} />
                      <DeliveryBox config={storeConfig} />
                    </SoldOutTop>
                  )}
                </Show>

                <SiblingTable
                  product={product}
                  rows={siblings.rows}
                  collection={siblings.collection}
                />

                <div class="mt-14 grid items-start gap-5 lg:grid-cols-2">
                  <Show when={product.description}>
                    {(description) => <Description text={description()} />}
                  </Show>
                  <Show when={product.label}>{(label) => <LabelFacts label={label()} />}</Show>
                  <Specs product={product} />
                  <Show when={product.label}>{(label) => <LabelNotes label={label()} />}</Show>
                </div>

                <Show when={more.length > 0}>
                  <section class="mt-14">
                    <Heading>Бусад бараа</Heading>
                    <div class="mt-5 grid grid-cols-2 gap-x-3.5 gap-y-6.5 md:grid-cols-4 md:gap-x-6 md:gap-y-8.5">
                      <For each={more} keyed={(other) => other.id}>
                        {(other) => <StaticProductCard product={other()} />}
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
