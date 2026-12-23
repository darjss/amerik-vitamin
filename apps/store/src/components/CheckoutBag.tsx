import type { StoreConfigView } from "@amerik/contracts";
import { money } from "@amerik/sdk/format";
import { For, onSettled } from "solid-js";

import type { CartApi } from "../lib/cart";
import { useCart } from "../lib/cart";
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
    <details ref={bag} class={["bag patch", { invisible: !cart.ready() }]}>
      <summary>
        <span class="thumbs">
          <For each={cart.state.items.slice(0, 3)} keyed={(item) => item.product.id}>
            {(item) => (
              <StoreImage
                src={item().product.image ?? undefined}
                alt=""
                width={60}
                eager
                class="mul"
              />
            )}
          </For>
        </span>
        <span class="min-w-0 flex-1 leading-tight">
          <b class="block text-[18px] tabular-nums">{money(props.totals.grandTotal)}</b>
          <span class="text-[14px] font-medium text-ink-muted">
            {cart.state.items.length} төрөл, {props.totals.totalBottles} ш
          </span>
        </span>
        <span class="stitch text-[15px]">Засах</span>
      </summary>
      <div class="px-5 pb-5">
        <CartLines config={props.config} />
        <CartTotals totals={props.totals} deliveryLabel={props.deliveryLabel} />
      </div>
    </details>
  );
}
