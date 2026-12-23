import type { StoreConfigView } from "@amerik/contracts";
import { createEffect, Show } from "solid-js";

import { useCart } from "../lib/cart";
import { Art } from "./Art";
import { CartLines, CartTotals } from "./CartLines";

export function CartDrawer(props: { config?: StoreConfigView }) {
  const cart = useCart();
  let dialog!: HTMLDialogElement;

  const summary = () => (props.config ? cart.totals(props.config) : undefined);

  createEffect(
    () => cart.state.open,
    (open) => (open && !dialog.open ? dialog.showModal() : open ? undefined : dialog.close()),
  );

  return (
    <dialog
      ref={dialog}
      class="sheet right"
      aria-label="Таны сагс"
      onClose={() => cart.closeCart()}
      onClick={(event) => (event.target === dialog ? dialog.close() : undefined)}
    >
      <div class="sheet-head">
        <h2>Таны сагс</h2>
        <button type="button" class="close" aria-label="Хаах" onClick={() => dialog.close()}>
          ×
        </button>
      </div>
      <Show
        when={cart.state.items.length > 0}
        fallback={
          <div class="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
            <Art name="s4" width={230} height={220} class="w-40" />
            <p class="text-[18px] font-bold">Сагс хоосон байна</p>
            <a class="cloth" href="/c/all" onClick={() => dialog.close()}>
              Бараа харах
            </a>
          </div>
        }
      >
        <div class="flex-1 overflow-y-auto px-5">
          <CartLines config={props.config} onNavigate={() => dialog.close()} />
          <Show when={props.config}>
            {(config) => (
              <p class="border-t-2 border-dashed border-line py-3 text-[14px] text-ink-muted">
                Нэг барааг 2 ширхэг авбал −{config().bundle2DiscountPct}%, 3-аас дээш бол −
                {config().bundle3DiscountPct}%.
              </p>
            )}
          </Show>
        </div>
        <div class="space-y-3 px-5 pt-4 pb-[calc(18px+env(safe-area-inset-bottom))] border-t-2 border-dashed border-line">
          <Show when={summary()}>{(totals) => <CartTotals totals={totals()} />}</Show>
          <a class="cloth" href="/checkout" onClick={() => dialog.close()}>
            Захиалах
          </a>
        </div>
      </Show>
    </dialog>
  );
}
