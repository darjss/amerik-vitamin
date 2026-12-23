import type { StoreConfigView } from "@amerik/contracts";
import { money } from "@amerik/sdk/format";
import { For, Show } from "solid-js";

import { useCart } from "../lib/cart";
import { bundleQuote } from "../lib/store-format";
import { QuantityStepper } from "./QuantityStepper";
import { StoreImage } from "./StoreImage";

export function CartLines(props: { config?: StoreConfigView; onNavigate?: () => void }) {
  const cart = useCart();

  return (
    <ul class="lines">
      <For each={cart.state.items} keyed={(item) => item.product.id}>
        {(item) => {
          const quote = () =>
            props.config
              ? bundleQuote(item().product.price, item().quantity, props.config)
              : undefined;

          const full = () => item().product.price * item().quantity;

          return (
            <li class="flex gap-3 py-4">
              <a
                href={`/p/${item().product.slug}`}
                onClick={() => props.onNavigate?.()}
                class="h-22 w-18 shrink-0"
              >
                <StoreImage
                  src={item().product.image ?? undefined}
                  alt=""
                  width={120}
                  eager
                  class="mul h-full w-full object-contain"
                />
              </a>
              <div class="min-w-0 flex-1">
                <a
                  href={`/p/${item().product.slug}`}
                  onClick={() => props.onNavigate?.()}
                  class="line-clamp-2 text-[15px] font-semibold leading-snug"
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
                    <b class="text-[17px]">{money(quote()?.total ?? full())}</b>
                    <Show when={(quote()?.saved ?? 0) > 0}>
                      <div class="text-[13px] text-ink-muted">
                        <s>{money(full())}</s> −{quote()?.discountPct}%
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
  deliveryLabel?: string;
}) {
  return (
    <dl class="space-y-2 text-[15px] tabular-nums">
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
        <dt>{props.deliveryLabel ?? "Хүргэлт"}</dt>
        <dd>{money(props.totals.deliveryFee)}</dd>
      </div>
      <div class="flex justify-between border-t-2 border-dashed border-line pt-2 text-[19px] font-extrabold tracking-tight">
        <dt>Нийт</dt>
        <dd>{money(props.totals.grandTotal)}</dd>
      </div>
    </dl>
  );
}
