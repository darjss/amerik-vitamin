import type { StoreProductCard } from "@amerik/contracts";
import * as Match from "effect/Match";
import { Show } from "solid-js";

import { useCart } from "../cart";
import { formText, money, productStockState, stockLabel } from "../format";
import { StoreImage } from "./StoreImage";

export function ProductCard(props: { product: StoreProductCard; eager?: boolean }) {
  const cart = useCart();
  const stockState = () => productStockState(props.product.stock);
  const outOfStock = () => stockState() === "out";

  const subline = () => {
    const parts = [
      props.product.potency,
      `${props.product.count} ш`,
      formText[props.product.form],
    ].filter((part): part is string => Boolean(part));

    return parts.join(" · ");
  };

  return (
    <article class="group flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-surface transition hover:border-ink/25">
      <a
        href={`/p/${props.product.slug}`}
        class="relative block aspect-[4/5] w-full bg-surface p-4 no-underline sm:p-5"
      >
        <StoreImage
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
            <button
              type="button"
              onClick={() => {
                cart.addItem(props.product, 1);
                cart.openCart();
              }}
              class="inline-flex h-8 items-center justify-center rounded-full bg-ink px-3 text-[12px] font-semibold text-surface transition hover:bg-ink/85 active:scale-[0.97]"
            >
              + Сагс
            </button>
          </Show>
        </div>
      </div>
    </article>
  );
}
