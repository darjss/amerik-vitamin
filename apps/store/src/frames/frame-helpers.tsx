import type { StoreProductCard } from "@amerik/contracts";
import { money, responsiveImageProps } from "@amerik/sdk/format";

import { getRequestEvent } from "@solidjs/web";
import { For, Show } from "solid-js";

import { toCartProductSeed } from "../lib/cart";
import { REDIRECT_CACHE_CONTROL } from "../lib/seo";
import { Blossom } from "../ui/Blossom";
import { ButtonLink } from "../ui/Button";
import { scrap } from "../ui/Form";
import { PhotoPatch } from "../ui/Photo";
import { Tabletop } from "../ui/Tabletop";
import { countText, productStockState, stockLabel, supply } from "../lib/store-format";

export const applyResponseStatus = (status: number, location?: string) => {
  const event = getRequestEvent();

  const _applied = event
    ? ((event.response.status = status),
      location
        ? (event.response.headers.set("Location", location),
          event.response.headers.set("Cache-Control", REDIRECT_CACHE_CONTROL))
        : undefined)
    : undefined;
};

const CARD_IMAGE_BREAKPOINTS = [180, 240, 360] as const;

const THUMB_BREAKPOINTS = [88, 144] as const;

const CARD_IMAGE_SIZES = "(max-width: 640px) 45vw, (max-width: 1024px) 30vw, 260px";

export function StaticBottleImage(props: {
  src: string | undefined;
  alt: string;
  width: number;
  thumb?: boolean;
  priority?: boolean;
  eager?: boolean;
}) {
  return (
    <Show
      when={props.src}
      fallback={
        <div class="flex h-full w-full items-center justify-center bg-surface text-sm text-ink-muted">
          Зураггүй
        </div>
      }
    >
      {(src) => {
        const attrs = responsiveImageProps({
          src: src(),
          width: props.width,
          breakpoints: props.thumb ? THUMB_BREAKPOINTS : CARD_IMAGE_BREAKPOINTS,
          sizes: props.thumb ? "44px" : CARD_IMAGE_SIZES,
          priority: props.priority,
          eager: props.eager,
        });

        return (
          <img
            src={attrs.src}
            srcset={attrs.srcset}
            sizes={attrs.sizes}
            alt={props.alt}
            width={attrs.width}
            height={attrs.height}
            loading={attrs.loading}
            fetchpriority={attrs.fetchpriority}
            decoding={attrs.decoding}
            class="h-full w-full object-contain"
          />
        );
      }}
    </Show>
  );
}

function StaticProductCard(props: {
  product: StoreProductCard;
  priority?: boolean;
  eager?: boolean;
}) {
  const stockState = () => productStockState(props.product.stock);
  const outOfStock = () => stockState() === "out";

  const amounts = () => supply(props.product);

  const photoAlt = () => `${props.product.brandName} ${props.product.name}`;

  return (
    <article class="product-card group relative flex h-full flex-col" data-hop="">
      <a
        class={["snipped weave relative block p-2.5 md:p-4", scrap(props.product.slug.length)]}
        href={`/p/${props.product.slug}`}
      >
        <Blossom kind={props.product.slug.length} />
        <Show when={stockState() !== "in"}>
          <span class="absolute bottom-2 left-2 z-2 -rotate-2 bg-surface px-2 py-0.5 text-xs font-semibold shadow-lift">
            {stockLabel(props.product.stock)}
          </span>
        </Show>
        <Show
          when={props.product.cutout}
          fallback={
            <PhotoPatch frame="card" class="group-hover:scale-103 group-hover:-rotate-2">
              <StaticBottleImage
                src={props.product.images[0]}
                alt={photoAlt()}
                width={360}
                priority={props.priority}
                eager={props.eager}
              />
            </PhotoPatch>
          }
        >
          {(cutout) => (
            <Tabletop
              cutout={cutout()}
              alt={photoAlt()}
              sizes={CARD_IMAGE_SIZES}
              tagged={stockState() !== "in"}
              priority={props.priority}
              eager={props.eager}
            />
          )}
        </Show>
      </a>

      <div class="flex flex-1 flex-col gap-1 pt-3">
        <a
          href={`/b/${props.product.brandSlug}`}
          class="w-fit text-sm font-semibold text-ink-muted"
        >
          {props.product.brandName}
        </a>

        <a
          href={`/p/${props.product.slug}`}
          class="line-clamp-2 text-base font-semibold leading-snug tracking-tight sm:text-md"
        >
          {props.product.nameMn}
        </a>

        <p class="text-sm text-ink-muted">
          {countText(props.product)}
          <Show when={amounts().days}>{(days) => <>, {days()} хоног</>}</Show>
        </p>

        <div class="mt-auto flex items-end justify-between gap-2 pt-1">
          <span class="min-w-0 pb-1 text-lg font-black leading-tight tabular-nums tracking-tight">
            {money(props.product.price)}
            <Show when={amounts().perDay}>
              {(perDay) => (
                <span class="block text-xs font-medium tracking-normal text-ink-muted">
                  өдөрт {money(perDay())}
                </span>
              )}
            </Show>
          </span>

          <Show
            when={!outOfStock()}
            fallback={
              <ButtonLink tone="ink" href={`/p/${props.product.slug}`} class="shrink-0">
                Үзэх
              </ButtonLink>
            }
          >
            <button
              type="button"
              data-cart-seed={JSON.stringify(toCartProductSeed(props.product))}
              class="sew-button"
              aria-label={`Сагсанд нэмэх · ${props.product.nameMn}`}
            >
              +
            </button>
          </Show>
        </div>
      </div>
    </article>
  );
}

export function ProductGrid(props: {
  products: ReadonlyArray<StoreProductCard>;
  first?: boolean;
  class?: string;
}) {
  return (
    <div
      class={[
        "grid grid-cols-2 gap-x-3.5 gap-y-6.5 md:grid-cols-4 md:gap-x-6 md:gap-y-8.5",
        props.class,
      ]}
    >
      <For each={props.products} keyed={(product) => product.id}>
        {(product, index) => (
          <StaticProductCard
            product={product()}
            priority={props.first && index() === 0}
            eager={props.first && index() < 4}
          />
        )}
      </For>
    </div>
  );
}
