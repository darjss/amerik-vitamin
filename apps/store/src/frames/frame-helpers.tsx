import type { StoreConfigView, StoreProductCard } from "@amerik/contracts";
import { money, responsiveImageProps } from "@amerik/sdk/format";

import type { JSX } from "@solidjs/web";

import { Show } from "solid-js";

import { toCartProductSeed } from "../lib/cart";
import { Footer } from "../components/Footer";
import { countText, productStockState, stockLabel, supply } from "../lib/store-format";

const CARD_IMAGE_BREAKPOINTS = [180, 240, 360, 480] as const;

const THUMB_BREAKPOINTS = [88, 144] as const;

const CARD_IMAGE_SIZES = "(max-width: 640px) 45vw, (max-width: 1024px) 30vw, 260px";

export function StaticBottleImage(props: {
  src: string | undefined;
  alt: string;
  width: number;
  thumb?: boolean;
  priority?: boolean;
  eager?: boolean;
  class?: string;
}) {
  return (
    <Show
      when={props.src}
      fallback={
        <div class="flex h-full w-full items-center justify-center bg-surface text-[14px] text-ink-muted">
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
            class={props.class ?? "h-full w-full object-contain"}
          />
        );
      }}
    </Show>
  );
}

export function StaticProductCard(props: {
  product: StoreProductCard;
  priority?: boolean;
  eager?: boolean;
  save?: JSX.Element;
  children?: JSX.Element;
}) {
  const stockState = () => productStockState(props.product.stock);
  const outOfStock = () => stockState() === "out";

  const amounts = () => supply(props.product);

  return (
    <article class="product-card group relative flex h-full flex-col" data-hop="">
      {props.save}
      <a class="mat" href={`/p/${props.product.slug}`}>
        <Show when={stockState() !== "in"}>
          <span>{stockLabel(props.product.stock)}</span>
        </Show>
        <div class="aspect-square">
          <StaticBottleImage
            src={props.product.images[0]}
            alt={`${props.product.brandName} ${props.product.name}`}
            width={360}
            priority={props.priority}
            eager={props.eager}
            class="h-full w-full object-contain"
          />
        </div>
      </a>

      <div class="flex flex-1 flex-col gap-1 pt-3">
        <a href={`/b/${props.product.brandSlug}`} class="w-fit byline">
          {props.product.brandName}
        </a>

        <a
          href={`/p/${props.product.slug}`}
          class="line-clamp-2 text-[15px] font-semibold leading-snug tracking-tight sm:text-[17px]"
        >
          {props.product.nameMn}
        </a>

        <p class="text-[14px] text-ink-muted">
          {countText(props.product)}
          <Show when={amounts().days}>{(days) => <>, {days()} хоног</>}</Show>
        </p>

        <div class="mt-auto flex items-end justify-between gap-2 pt-1">
          <span class="min-w-0 pb-1 text-[19px] font-extrabold leading-tight tabular-nums tracking-tight">
            {money(props.product.price)}
            <Show when={amounts().perDay}>
              {(perDay) => (
                <span class="block text-[13px] font-medium tracking-normal text-ink-muted">
                  өдөрт {money(perDay())}
                </span>
              )}
            </Show>
          </span>

          <Show
            when={!outOfStock()}
            fallback={
              <a href={`/p/${props.product.slug}`} class="inkbtn shrink-0">
                Үзэх
              </a>
            }
          >
            {props.children ?? (
              <button
                type="button"
                data-cart-seed={JSON.stringify(toCartProductSeed(props.product))}
                class="plus"
                aria-label={`Сагсанд нэмэх · ${props.product.nameMn}`}
              >
                +
              </button>
            )}
          </Show>
        </div>
      </div>
    </article>
  );
}

export function StaticFooter(props: { config: StoreConfigView }) {
  return <Footer config={props.config} />;
}
