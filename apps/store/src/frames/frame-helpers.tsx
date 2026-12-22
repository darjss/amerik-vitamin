import type { StoreConfigView, StoreProductCard } from "@amerik/contracts";
import { money, responsiveImageProps } from "@amerik/sdk/format";

import type { JSX } from "@solidjs/web";

import { Show } from "solid-js";

import { toCartProductSeed } from "../lib/cart";
import { Footer } from "../components/Footer";
import { formText, productStockState, stockLabel } from "../lib/store-format";

const CARD_IMAGE_BREAKPOINTS = [180, 240, 360, 480] as const;

const CARD_IMAGE_SIZES = "(max-width: 640px) 45vw, (max-width: 1024px) 30vw, 260px";

function StaticBottleImage(props: {
  src: string | undefined;
  alt: string;
  width: number;
  priority?: boolean;
  eager?: boolean;
  class?: string;
}) {
  return (
    <Show
      when={props.src}
      fallback={
        <div class="flex h-full w-full items-center justify-center bg-surface text-xs font-medium tracking-wide text-ink-muted">
          Зураггүй
        </div>
      }
    >
      {(src) => {
        const attrs = responsiveImageProps({
          src: src(),
          width: props.width,
          breakpoints: CARD_IMAGE_BREAKPOINTS,
          sizes: CARD_IMAGE_SIZES,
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

  const subline = () =>
    [props.product.potency, `${props.product.count} ш`, formText[props.product.form]]
      .filter((part): part is string => Boolean(part))
      .join(" · ");

  return (
    <article class="product-card group relative flex h-full flex-col">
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
            class="h-full w-full object-contain transition duration-300 group-hover:scale-[1.03]"
          />
        </div>
      </a>

      <div class="flex flex-1 flex-col gap-1 pt-3">
        <a href={`/b/${props.product.brandSlug}`} class="w-fit byline">
          {props.product.brandName}
        </a>

        <a
          href={`/p/${props.product.slug}`}
          class="text-[14px] font-semibold leading-snug tracking-tight text-ink no-underline sm:text-[17px]"
        >
          {props.product.nameMn}
        </a>

        <p class="text-[11.5px] text-ink-muted sm:text-[12px]">{subline()}</p>

        <div class="mt-auto flex border-t border-dashed border-line items-center justify-between gap-1.5 pt-2">
          <span class="min-w-0 truncate text-[15px] font-bold tabular-nums tracking-tight text-ink sm:text-[16px]">
            {money(props.product.price)}
          </span>

          <Show
            when={!outOfStock()}
            fallback={
              <a
                href={`/p/${props.product.slug}`}
                class="inline-flex h-8 shrink-0 items-center justify-center whitespace-nowrap rounded-full border border-line bg-canvas px-2.5 text-[12px] font-semibold text-ink no-underline transition hover:border-ink/30 sm:px-3"
              >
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
