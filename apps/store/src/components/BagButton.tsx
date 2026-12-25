import { isServer } from "@solidjs/web";
import { Show } from "solid-js";

import { useCart } from "../lib/cart";
import { IconButton } from "../ui/Button";

let cartDrawerPrefetched = false;

export const prefetchCartDrawer = () => {
  const _warm =
    !isServer && !cartDrawerPrefetched
      ? ((cartDrawerPrefetched = true), void import("./CartDrawer"))
      : undefined;
};

export function BagButton(props: { onOpen?: () => void }) {
  const cart = useCart();

  return (
    <IconButton
      data-bag=""
      aria-label={`Сагс, ${cart.count()} ширхэг`}
      onPointerEnter={prefetchCartDrawer}
      onTouchStart={prefetchCartDrawer}
      onClick={() => {
        props.onOpen?.();
        cart.openCart();
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 9h16l1 12H3zM8 12V7a4 4 0 0 1 8 0v5" />
      </svg>
      <Show when={cart.count()} keyed>
        {(count) => (
          <b class="absolute top-0 right-0 min-w-5 animate-bump rounded-full bg-thread px-1 text-center text-xs leading-5 font-bold text-ink">
            {count}
          </b>
        )}
      </Show>
    </IconButton>
  );
}
