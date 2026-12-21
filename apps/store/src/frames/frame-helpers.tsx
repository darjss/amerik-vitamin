import { IMAGE_HOST } from "@amerik/contracts";
import type { StoreConfigView, StoreProductCard } from "@amerik/contracts";
import { transformProps } from "@unpic/core";
import * as Match from "effect/Match";
import type { JSX } from "@solidjs/web";

import { Show } from "solid-js";

import { formatCutoffTime, formText, money, productStockState, stockLabel } from "../format";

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
          loading={props.eager ? "eager" : "lazy"}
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
    <article class="group flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-surface transition hover:border-ink/25">
      <a
        href={`/p/${props.product.slug}`}
        class="relative block aspect-[4/5] w-full bg-surface p-4 no-underline sm:p-5"
      >
        <StaticBottleImage
          src={props.product.images[0]}
          alt={`${props.product.brandName} ${props.product.name}`}
          width={360}
          eager={props.eager}
          class="h-full w-full object-contain transition duration-300 group-hover:scale-[1.03]"
        />
        <span
          class={Match.value(stockState()).pipe(
            Match.when(
              "out",
              () =>
                "absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full border border-danger/20 bg-danger-soft px-2 py-0.5 text-[11px] font-semibold text-danger",
            ),
            Match.when(
              "low",
              () =>
                "absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full border border-warn/25 bg-warn-soft px-2 py-0.5 text-[11px] font-semibold text-warn",
            ),
            Match.when(
              "in",
              () =>
                "absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full border border-accent/20 bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent",
            ),
            Match.exhaustive,
          )}
        >
          <span class="h-1.5 w-1.5 rounded-full bg-current" />
          {stockLabel(props.product.stock)}
        </span>
      </a>

      <div class="flex flex-1 flex-col gap-1.5 border-t border-line/70 p-3.5 sm:p-4">
        <a
          href={`/b/${props.product.brandSlug}`}
          class="w-fit text-[11px] font-semibold uppercase tracking-wide text-ink-muted no-underline hover:text-ink"
        >
          {props.product.brandName}
        </a>

        <a
          href={`/p/${props.product.slug}`}
          class="line-clamp-2 text-[14px] font-semibold leading-snug tracking-tight text-ink no-underline sm:text-[15px]"
        >
          {props.product.nameMn}
        </a>

        <p class="text-[12px] text-ink-muted">{subline()}</p>

        <div class="mt-auto flex items-center justify-between gap-2 pt-2.5">
          <span class="text-[16px] font-bold tabular-nums tracking-tight text-ink">
            {money(props.product.price)}
          </span>

          <Show
            when={!outOfStock()}
            fallback={
              <a
                href={`/p/${props.product.slug}`}
                class="inline-flex h-8 items-center justify-center rounded-full border border-line bg-canvas px-3 text-[12px] font-semibold text-ink no-underline transition hover:border-ink/30"
              >
                Үзэх
              </a>
            }
          >
            {props.children}
          </Show>
        </div>
      </div>
    </article>
  );
}

export function StaticFooter(props: { config: StoreConfigView }) {
  return (
    <footer class="mt-14 border-t border-line bg-surface">
      <div class="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-[13px] text-ink-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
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
    </footer>
  );
}
