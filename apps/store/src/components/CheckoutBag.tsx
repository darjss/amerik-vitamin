import type { StoreConfigView } from "@amerik/contracts";
import { money } from "@amerik/sdk/format";
import { For, onSettled } from "solid-js";

import type { CartApi } from "../lib/cart";
import { useCart } from "../lib/cart";
import { Patch } from "../ui/Patch";
import { PhotoPatch } from "../ui/Photo";
import { CartLines, CartTotals } from "./CartLines";
import { StoreImage } from "./StoreImage";

export function CheckoutBag(props: {
  config: StoreConfigView;
  totals: ReturnType<CartApi["totals"]>;
  deliveryLabel: string;
}) {
  const cart = useCart();
  let bag!: HTMLDetailsElement;

  onSettled(() => {
    bag.open = window.matchMedia("(min-width: 960px)").matches;
  });

  return (
    <Patch pad="none">
      <details ref={bag} class={{ invisible: !cart.ready() }}>
        <summary class="flex list-none items-center gap-3 px-4.5 py-3.5 [&::-webkit-details-marker]:hidden">
          <span class="flex flex-none -space-x-3">
            <For each={cart.state.items.slice(0, 3)} keyed={(item) => item.product.id}>
              {(item) => (
                <PhotoPatch frame="thumb" class="h-12 w-10 odd:-rotate-3 even:rotate-3">
                  <StoreImage src={item().product.image ?? undefined} alt="" width={60} eager />
                </PhotoPatch>
              )}
            </For>
          </span>
          <span class="min-w-0 flex-1 leading-tight">
            <b class="block text-lg tabular-nums">{money(props.totals.grandTotal)}</b>
            <span class="text-sm font-medium text-ink-muted">
              {cart.state.items.length} төрөл, {props.totals.totalBottles} ш
            </span>
          </span>
          <span class="text-base font-bold text-accent underline decoration-dashed underline-offset-4">
            Засах
          </span>
        </summary>
        <div class="px-5 pb-5">
          <CartLines config={props.config} />
          <CartTotals totals={props.totals} deliveryLabel={props.deliveryLabel} />
        </div>
      </details>
    </Patch>
  );
}
