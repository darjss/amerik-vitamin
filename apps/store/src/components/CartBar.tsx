import type { StoreConfigView } from "@amerik/contracts";
import { money } from "@amerik/sdk/format";
import { Errored, lazy, Loading, Show } from "solid-js";

import { useCart } from "../lib/cart";
import { ButtonLink } from "../ui/Button";

const MiniBag = lazy(() => import("./MiniBag").then((mod) => ({ default: mod.MiniBag })));

export function CartBar(props: { config: StoreConfigView }) {
  const cart = useCart();

  return (
    <Show when={cart.count() > 0}>
      <div
        data-page-bar=""
        class="fixed inset-x-0 bottom-0 z-25 flex animate-rise items-center gap-3 bg-canvas px-4 pt-2.5 pb-safe shadow-bar md:hidden"
      >
        <button
          type="button"
          class="flex items-center gap-3 text-left text-xs leading-tight"
          onClick={() => cart.openCart()}
        >
          <span data-bag="" class="-mt-7 block h-18 w-18">
            <Errored fallback={() => null}>
              <Loading fallback={null}>
                <MiniBag items={cart.state.items} />
              </Loading>
            </Errored>
          </span>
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
          preload="viewport"
          onClick={() => cart.trackCheckout(props.config)}
        >
          Захиалах
        </ButtonLink>
      </div>
    </Show>
  );
}
