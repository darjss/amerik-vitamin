import type { StoreConfigView } from "@amerik/contracts";
import { money } from "@amerik/sdk/format";
import { Show } from "solid-js";

import { useCart } from "../lib/cart";
import { Art } from "./Art";

export function CartBar(props: { config: StoreConfigView }) {
  const cart = useCart();

  return (
    <Show when={cart.count() > 0}>
      <div class="cartbar">
        <button type="button" onClick={() => cart.openCart()}>
          <Art name="tote" width={120} height={188} eager />
          <span>
            {cart.count()} ш
            <b class="tabular-nums">{money(cart.totals(props.config).discountedSubtotal)}</b>
          </span>
        </button>
        <a class="cloth" href="/checkout">
          Захиалах
        </a>
      </div>
    </Show>
  );
}
