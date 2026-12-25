import type { StoreConfigView } from "@amerik/contracts";
import { money } from "@amerik/sdk/format";
import { isServer } from "@solidjs/web";
import { For, Show } from "solid-js";

import { useCart } from "../lib/cart";
import { bundleQuote } from "../lib/store-format";
import { QuantityStepper } from "./QuantityStepper";
import { PhotoPatch } from "../ui/Photo";
import { StoreImage } from "./StoreImage";

const CHECKOUT_CONFIG_TTL_MS = 300_000;

type CachedCheckoutConfig = {
  readonly config: StoreConfigView;
  readonly beforeCutoff: boolean;
  readonly expiresAt: number;
};

let cachedCheckoutConfig: CachedCheckoutConfig | undefined;

export const rememberCheckoutConfig = (config: StoreConfigView, beforeCutoff: boolean) => {
  const _saved = isServer
    ? undefined
    : (cachedCheckoutConfig = {
        config,
        beforeCutoff,
        expiresAt: performance.now() + CHECKOUT_CONFIG_TTL_MS,
      });
};

export const readCachedCheckoutConfig = () =>
  !isServer && cachedCheckoutConfig && cachedCheckoutConfig.expiresAt > performance.now()
    ? cachedCheckoutConfig
    : undefined;

export function CartLines(props: { config: StoreConfigView }) {
  const cart = useCart();

  return (
    <ul class="divide-y-2 divide-dashed divide-line">
      <For each={cart.state.items} keyed={(item) => item.product.id}>
        {(item) => {
          const quote = () => bundleQuote(item().product.price, item().quantity, props.config);

          return (
            <li class="flex gap-3 py-4">
              <a href={`/p/${item().product.slug}`} class="shrink-0">
                <PhotoPatch frame="thumb" class="h-22 w-18">
                  <StoreImage src={item().product.image ?? undefined} alt="" width={120} eager />
                </PhotoPatch>
              </a>
              <div class="min-w-0 flex-1">
                <a
                  href={`/p/${item().product.slug}`}
                  class="line-clamp-2 text-base font-semibold leading-snug"
                >
                  {item().product.nameMn}
                </a>
                <div class="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <QuantityStepper
                    name={item().product.nameMn}
                    quantity={item().quantity}
                    onChange={(quantity) => cart.setQuantity(item().product.id, quantity)}
                  />
                  <div class="text-right tabular-nums">
                    <b class="text-md">{money(quote().total)}</b>
                    <Show when={quote().saved > 0}>
                      <div class="text-xs text-ink-muted">
                        <s>{money(quote().full)}</s> −{quote().discountPct}%
                      </div>
                    </Show>
                  </div>
                </div>
              </div>
            </li>
          );
        }}
      </For>
    </ul>
  );
}

export function CartTotals(props: {
  totals: {
    readonly subtotal: number;
    readonly discountAmount: number;
    readonly deliveryFee: number;
    readonly grandTotal: number;
  };
  tight?: boolean;
}) {
  return (
    <dl class={["text-base tabular-nums", props.tight ? "space-y-1" : "space-y-2"]}>
      <div class="flex justify-between">
        <dt>Бараа</dt>
        <dd>{money(props.totals.subtotal)}</dd>
      </div>
      <Show when={props.totals.discountAmount > 0}>
        <div class="flex justify-between text-accent">
          <dt>Олноор авсны хөнгөлөлт</dt>
          <dd>−{money(props.totals.discountAmount)}</dd>
        </div>
      </Show>
      <div class="flex justify-between">
        <dt>Хүргэлт</dt>
        <dd>{money(props.totals.deliveryFee)}</dd>
      </div>
      <div class="flex justify-between border-t-2 border-dashed border-line pt-2 text-lg font-black tracking-tight">
        <dt>Нийт</dt>
        <dd>{money(props.totals.grandTotal)}</dd>
      </div>
    </dl>
  );
}
