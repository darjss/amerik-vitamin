import type { StoreConfigView } from "@amerik/contracts";
import { money } from "@amerik/sdk/format";
import { Show } from "solid-js";

import { useCart } from "../lib/cart";
import { ButtonLink } from "../ui/Button";
import { Art } from "./Art";

export function CartBar(props: { config: StoreConfigView }) {
  const cart = useCart();

  return (
    <Show when={cart.count() > 0}>
      <div class="fixed inset-x-0 bottom-0 z-25 flex animate-rise items-center gap-3 bg-canvas px-4 pt-2.5 pb-safe shadow-bar md:hidden">
        <button
          type="button"
          class="flex items-center gap-2 text-left text-xs leading-tight"
          onClick={() => cart.openCart()}
        >
          <Art name="tote" width={120} height={188} eager class="h-13 w-auto" />
          <span>
            {cart.count()} ш
            <b class="block text-lg font-black tracking-tight tabular-nums">
              {money(cart.totals(props.config).discountedSubtotal)}
            </b>
          </span>
        </button>
        <ButtonLink
          class="flex-1"
          href="/checkout"
          onClick={() => cart.trackCheckout(props.config)}
        >
          Захиалах
        </ButtonLink>
      </div>
    </Show>
  );
}
