import type { StoreConfigView } from "@amerik/contracts";
import { Show } from "solid-js";

import { useCart } from "../lib/cart";
import { ButtonLink } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Art } from "./Art";
import { CartLines, CartTotals } from "./CartLines";

export function CartDrawer(props: { config?: StoreConfigView }) {
  const cart = useCart();
  const summary = () => (props.config ? cart.totals(props.config) : undefined);

  return (
    <Dialog side="right" title="Таны сагс" open={cart.state.open} onClose={() => cart.closeCart()}>
      {(close) => (
        <Show
          when={cart.state.items.length > 0}
          fallback={
            <div class="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
              <Art name="walker" width={220} height={273} class="w-40 animate-nod" />
              <p class="text-lg font-bold">Сагс хоосон байна</p>
              <ButtonLink href="/c/all" onClick={close}>
                Бараа харах
              </ButtonLink>
            </div>
          }
        >
          <div class="flex-1 overflow-y-auto px-5">
            <CartLines config={props.config} onNavigate={close} />
            <Show when={props.config}>
              {(config) => (
                <p class="border-t-2 border-dashed border-line py-3 text-sm text-ink-muted">
                  Нэг барааг 2 ширхэг авбал −{config().bundle2DiscountPct}%, 3-аас дээш бол −
                  {config().bundle3DiscountPct}%.
                </p>
              )}
            </Show>
          </div>
          <div class="space-y-3 border-t-2 border-dashed border-line px-5 pt-4 pb-safe">
            <Show when={summary()}>{(totals) => <CartTotals totals={totals()} />}</Show>
            <ButtonLink
              href="/checkout"
              onClick={() => (cart.trackCheckout(props.config), close())}
            >
              Захиалах
            </ButtonLink>
          </div>
        </Show>
      )}
    </Dialog>
  );
}
