import type { StoreConfigView, StoreProductCard } from "@amerik/contracts";
import { IMAGE_HOST, money } from "@amerik/sdk/format";
import { transformProps } from "@unpic/core";
import * as Match from "effect/Match";
import type { JSX } from "@solidjs/web";

import { For, Show } from "solid-js";

import { toCartProductSeed } from "../lib/cart";
import { POLICY_LINKS } from "../lib/seo";
import { formatCutoffTime, formText, productStockState, stockLabel } from "../lib/store-format";

const imageOrigin = `https://${IMAGE_HOST}/`;

const serverImageUrl = (url: string, width: number): string => {
  const result = url.startsWith(imageOrigin)
    ? `${imageOrigin}cdn-cgi/image/width=${width},quality=82,format=auto/${url.slice(imageOrigin.length)}`
    : url.startsWith("/img/")
      ? import.meta.env.DEV
        ? url
        : `/cdn-cgi/image/width=${width},quality=82,format=auto${url}`
      : transformProps({ src: url, width, aspectRatio: 1, layout: "constrained" }).src;

  return result === undefined ? url : String(result);
};

const serverImageSrcset = (url: string, baseWidth: number) =>
  url.startsWith("/img/")
    ? undefined
    : [1, 2].map((density) => `${serverImageUrl(url, baseWidth * density)} ${density}x`).join(", ");

function StaticBottleImage(props: {
  src: string | undefined;
  alt: string;
  width: number;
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
      {(src) => (
        <img
          src={serverImageUrl(src(), props.width)}
          srcset={serverImageSrcset(src(), props.width)}
          alt={props.alt}
          width={props.width}
          height={props.width}
          loading={props.eager ? "eager" : "lazy"}
          fetchpriority={props.eager ? "high" : undefined}
          decoding="async"
          class={props.class ?? "h-full w-full object-contain"}
        />
      )}
    </Show>
  );
}

export function StaticProductCard(props: {
  product: StoreProductCard;
  eager?: boolean;
  children?: JSX.Element;
}) {
  const stockState = () => productStockState(props.product.stock);
  const outOfStock = () => stockState() === "out";

  const subline = () =>
    [props.product.potency, `${props.product.count} ш`, formText[props.product.form]]
      .filter((part): part is string => Boolean(part))
      .join(" · ");

  return (
    <article class="product-card group flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-surface transition hover:border-ink/25">
      <a
        href={`/p/${props.product.slug}`}
        class="relative block w-full bg-surface px-3 pt-9 pb-3 no-underline sm:px-4 sm:pt-10 sm:pb-4"
      >
        <span
          class={Match.value(stockState()).pipe(
            Match.when(
              "out",
              () =>
                "absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full border border-danger/20 bg-danger-soft px-2 py-0.5 text-[10.5px] font-semibold leading-tight text-danger sm:left-3 sm:top-3 sm:text-[11px]",
            ),
            Match.when(
              "low",
              () =>
                "absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full border border-warn/25 bg-warn-soft px-2 py-0.5 text-[10.5px] font-semibold leading-tight text-warn sm:left-3 sm:top-3 sm:text-[11px]",
            ),
            Match.when(
              "in",
              () =>
                "absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full border border-accent/20 bg-accent-soft px-2 py-0.5 text-[10.5px] font-semibold leading-tight text-accent sm:left-3 sm:top-3 sm:text-[11px]",
            ),
            Match.exhaustive,
          )}
        >
          <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
          <span class="whitespace-nowrap">{stockLabel(props.product.stock)}</span>
        </span>

        <div class="aspect-square w-full lg:aspect-[6/5]">
          <StaticBottleImage
            src={props.product.images[0]}
            alt={`${props.product.brandName} ${props.product.name}`}
            width={360}
            eager={props.eager}
            class="h-full w-full object-contain transition duration-300 group-hover:scale-[1.03]"
          />
        </div>
      </a>

      <div class="flex flex-1 flex-col gap-1 border-t border-line/70 p-3 sm:p-3.5">
        <a
          href={`/b/${props.product.brandSlug}`}
          class="w-fit text-[10.5px] font-semibold uppercase tracking-wide text-ink-muted no-underline hover:text-ink sm:text-[11px]"
        >
          {props.product.brandName}
        </a>

        <a
          href={`/p/${props.product.slug}`}
          class="line-clamp-2 text-[13.5px] font-semibold leading-snug tracking-tight text-ink no-underline sm:text-[14.5px]"
        >
          {props.product.nameMn}
        </a>

        <p class="text-[11.5px] text-ink-muted sm:text-[12px]">{subline()}</p>

        <div class="mt-auto flex items-center justify-between gap-1.5 pt-2">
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
                class="inline-flex h-8 shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-ink px-2.5 text-[12px] font-semibold text-surface transition hover:bg-ink/85 active:scale-[0.97] sm:px-3"
              >
                + Сагс
              </button>
            )}
          </Show>
        </div>
      </div>
    </article>
  );
}

export function StaticFooter(props: { config: StoreConfigView }) {
  return (
    <footer class="mt-14 border-t border-line bg-surface">
      <div class="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-8 text-[13px] text-ink-muted sm:px-6">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div class="flex items-center gap-2.5">
            <img
              src="/logo.png"
              alt="Amerik Vitamin"
              width={24}
              height={24}
              class="h-6 w-6 rounded-full border border-line bg-surface object-cover"
            />
            <span class="font-semibold text-ink">Amerik Vitamin</span>
            <span>· АНУ-аас импортлосон бүтээгдэхүүн</span>
          </div>

          <div class="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
            <span>Хүргэлт: {money(props.config.deliveryFee)}</span>
            <span>Өдөр бүр {formatCutoffTime(props.config)} хүртэл захиалсан бол өнөөдөр</span>
          </div>
        </div>

        <nav
          aria-label="Мэдээлэл"
          class="flex flex-wrap gap-x-4 gap-y-2 border-t border-line/70 pt-4"
        >
          <For each={POLICY_LINKS} keyed={(link) => link.href}>
            {(link) => (
              <a
                href={link().href}
                class="text-[12.5px] text-ink-muted no-underline transition hover:text-ink"
              >
                {link().label}
              </a>
            )}
          </For>
        </nav>
      </div>
    </footer>
  );
}
