import type { StoreConfigView } from "@amerik/contracts";
import { For, Show } from "solid-js";

import { useCart } from "../cart";
import { money } from "../format";
import { StoreImage } from "./StoreImage";

export function CartDrawer(props: { config?: StoreConfigView }) {
  const cart = useCart();

  const summary = () => (props.config ? cart.totals(props.config) : undefined);

  return (
    <Show when={cart.state.open}>
      <div class="fixed inset-0 z-50 flex items-end justify-end sm:items-stretch">
        <button
          type="button"
          aria-label="Сагс хаах"
          onClick={() => cart.closeCart()}
          class="absolute inset-0 bg-ink/40 backdrop-blur-[2px]"
        />

        <aside
          role="dialog"
          aria-modal="true"
          aria-label="Таны сагс"
          class="relative flex max-h-[88dvh] w-full flex-col rounded-t-3xl bg-surface shadow-2xl sm:max-h-dvh sm:max-w-md sm:rounded-none sm:rounded-l-3xl"
        >
          <div class="flex items-center justify-between border-b border-line px-5 py-4">
            <div>
              <h2 class="text-[17px] font-bold tracking-tight text-ink">Таны сагс</h2>
              <Show when={summary()}>
                {(s) => (
                  <p class="text-[12px] text-ink-muted tabular-nums">{s().totalBottles} ширхэг</p>
                )}
              </Show>
            </div>
            <button
              type="button"
              onClick={() => cart.closeCart()}
              aria-label="Хаах"
              class="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-canvas text-[15px] font-semibold text-ink"
            >
              ×
            </button>
          </div>

          <Show
            when={cart.state.items.length > 0}
            fallback={
              <div class="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center">
                <p class="text-[15px] font-semibold text-ink">Сагс хоосон байна</p>
                <p class="max-w-xs text-[13px] text-ink-muted">
                  Каталогоос хэрэгтэй бүтээгдэхүүнээ сонгоод нэмнэ үү.
                </p>
                <button
                  type="button"
                  onClick={() => cart.closeCart()}
                  class="mt-2 inline-flex h-10 items-center justify-center rounded-full bg-ink px-5 text-[13px] font-semibold text-surface"
                >
                  Дэлгүүр үзэх
                </button>
              </div>
            }
          >
            <Show when={props.config}>
              {(config) => (
                <div class="border-b border-line bg-accent-soft/70 px-5 py-3 text-[12.5px] text-ink">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <span class="font-medium">Багцын хөнгөлөлт</span>
                    <span class="tabular-nums text-accent font-semibold">
                      2 ширхэг · -{config().bundle2DiscountPct}% · 3 ширхэг · -
                      {config().bundle3DiscountPct}%
                    </span>
                  </div>
                </div>
              )}
            </Show>

            <ul class="flex-1 divide-y divide-line overflow-y-auto px-5">
              <For each={cart.state.items} keyed={(item) => item.product.id}>
                {(item) => (
                  <li class="flex gap-3.5 py-4">
                    <a
                      href={`/p/${item().product.slug}`}
                      onClick={() => cart.closeCart()}
                      class="h-20 w-16 shrink-0 rounded-xl border border-line bg-surface p-1.5"
                    >
                      <StoreImage
                        src={item().product.images[0]}
                        alt={item().product.nameMn}
                        width={120}
                      />
                    </a>
                    <div class="flex min-w-0 flex-1 flex-col gap-1">
                      <span class="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                        {item().product.brandName}
                      </span>
                      <a
                        href={`/p/${item().product.slug}`}
                        onClick={() => cart.closeCart()}
                        class="line-clamp-2 text-[13.5px] font-semibold leading-snug text-ink no-underline"
                      >
                        {item().product.nameMn}
                      </a>
                      <div class="mt-auto flex items-center justify-between gap-2 pt-1.5">
                        <div class="inline-flex items-center rounded-full border border-line bg-canvas">
                          <button
                            type="button"
                            aria-label="Тоо багасгах"
                            onClick={() => cart.setQuantity(item().product.id, item().quantity - 1)}
                            class="flex h-7 w-7 items-center justify-center text-[15px] font-semibold text-ink"
                          >
                            −
                          </button>
                          <span class="min-w-6 text-center text-[12.5px] font-semibold tabular-nums">
                            {item().quantity}
                          </span>
                          <button
                            type="button"
                            aria-label="Тоо нэмэх"
                            onClick={() => cart.setQuantity(item().product.id, item().quantity + 1)}
                            class="flex h-7 w-7 items-center justify-center text-[15px] font-semibold text-ink"
                          >
                            +
                          </button>
                        </div>
                        <span class="text-[14px] font-bold tabular-nums text-ink">
                          {money(item().product.price * item().quantity)}
                        </span>
                      </div>
                    </div>
                  </li>
                )}
              </For>
            </ul>

            <Show when={summary()}>
              {(s) => (
                <div class="space-y-3 border-t border-line bg-canvas/70 px-5 py-4">
                  <div class="space-y-1.5 text-[13.5px]">
                    <div class="flex justify-between">
                      <span class="text-ink-muted">Барааны дүн</span>
                      <span class="font-medium tabular-nums">{money(s().subtotal)}</span>
                    </div>
                    <Show when={s().discountAmount > 0}>
                      <div class="flex justify-between text-accent">
                        <span class="font-medium">Багцын хөнгөлөлт (-{s().discountPct}%)</span>
                        <span class="font-semibold tabular-nums">-{money(s().discountAmount)}</span>
                      </div>
                    </Show>
                    <div class="flex justify-between">
                      <span class="text-ink-muted">Хүргэлт</span>
                      <span class="font-medium tabular-nums">{money(s().deliveryFee)}</span>
                    </div>
                    <div class="flex justify-between border-t border-line pt-2 text-[16px] font-bold">
                      <span>Нийт</span>
                      <span class="tabular-nums">{money(s().grandTotal)}</span>
                    </div>
                  </div>

                  <a
                    href="/checkout"
                    onClick={() => cart.closeCart()}
                    class="flex h-12 w-full items-center justify-center rounded-xl bg-ink px-4 text-[14.5px] font-semibold text-surface no-underline transition hover:bg-ink/90 active:scale-[0.99]"
                  >
                    Захиалга үргэлжлүүлэх · {money(s().grandTotal)}
                  </a>
                </div>
              )}
            </Show>
          </Show>
        </aside>
      </div>
    </Show>
  );
}
