import { createMemo, Errored, For, Loading, Show } from "solid-js";

import { ApiClient } from "../api/client";
import { runEffect } from "../api/solid-effect";
import { useCart } from "../cart";
import { CartDrawer } from "../components/CartDrawer";
import { Footer } from "../components/Footer";
import { Header } from "../components/Header";
import { CatalogSkeleton, Problem } from "../components/Problem";
import { SeoHead } from "../components/SeoHead";
import { StoreImage } from "../components/StoreImage";
import { money } from "../format";

export default function CheckoutPlaceholderPage() {
  const cart = useCart();
  const config = createMemo(() => runEffect(ApiClient.use((api) => api.storeConfig())));

  const summary = () => cart.totals(config());

  return (
    <Errored fallback={() => <Problem />}>
      <Loading fallback={<CatalogSkeleton />}>
        <SeoHead
          title="Захиалга баталгаажуулах — Amerik Vitamin"
          description="Сагсны дүн болон хүргэлтийн мэдээлэл."
        />
        <div class="flex min-h-dvh flex-col bg-canvas">
          <Header config={config()} />
          <main class="mx-auto w-full max-w-2xl flex-1 px-4 py-8 sm:px-6">
            <a href="/" class="text-[13px] font-medium text-ink-muted no-underline hover:text-ink">
              ← Каталог руу буцах
            </a>

            <h1 class="mt-4 text-[26px] font-bold tracking-tight text-ink">Захиалга</h1>

            <div class="mt-4 rounded-2xl border border-warn/25 bg-warn-soft px-4 py-3 text-[13.5px] text-warn">
              Төлбөрийн дэлгэц дараагийн шинэчлэлтээр (PR-14) бүрэн холбогдоно.
            </div>

            <Show
              when={cart.state.items.length > 0}
              fallback={
                <div class="mt-6 rounded-2xl border border-line bg-surface p-8 text-center">
                  <p class="text-[15px] font-semibold text-ink">Таны сагс хоосон байна</p>
                  <a
                    href="/"
                    class="mt-4 inline-flex h-10 items-center justify-center rounded-full bg-ink px-5 text-[13px] font-semibold text-surface no-underline"
                  >
                    Бүтээгдэхүүн сонгох
                  </a>
                </div>
              }
            >
              <div class="mt-6 rounded-2xl border border-line bg-surface p-5">
                <ul class="divide-y divide-line">
                  <For each={cart.state.items} keyed={(item) => item.product.id}>
                    {(item) => (
                      <li class="flex items-center gap-3.5 py-3">
                        <div class="h-14 w-12 shrink-0 rounded-lg border border-line bg-surface p-1">
                          <StoreImage
                            src={item().product.images[0]}
                            alt={item().product.nameMn}
                            width={96}
                          />
                        </div>
                        <div class="min-w-0 flex-1">
                          <div class="truncate text-[14px] font-semibold text-ink">
                            {item().product.nameMn}
                          </div>
                          <div class="text-[12px] text-ink-muted tabular-nums">
                            {item().quantity} × {money(item().product.price)}
                          </div>
                        </div>
                        <span class="text-[14px] font-bold tabular-nums text-ink">
                          {money(item().product.price * item().quantity)}
                        </span>
                      </li>
                    )}
                  </For>
                </ul>

                <div class="mt-4 space-y-1.5 border-t border-line pt-4 text-[14px]">
                  <div class="flex justify-between">
                    <span class="text-ink-muted">Барааны дүн</span>
                    <span class="tabular-nums">{money(summary().subtotal)}</span>
                  </div>
                  <Show when={summary().discountAmount > 0}>
                    <div class="flex justify-between text-accent">
                      <span>Багцын хөнгөлөлт (-{summary().discountPct}%)</span>
                      <span class="font-semibold tabular-nums">
                        -{money(summary().discountAmount)}
                      </span>
                    </div>
                  </Show>
                  <div class="flex justify-between">
                    <span class="text-ink-muted">Хүргэлт</span>
                    <span class="tabular-nums">{money(summary().deliveryFee)}</span>
                  </div>
                  <div class="flex justify-between border-t border-line pt-2 text-[16px] font-bold">
                    <span>Нийт</span>
                    <span class="tabular-nums">{money(summary().grandTotal)}</span>
                  </div>
                </div>
              </div>
            </Show>
          </main>
          <Footer config={config()} />
          <CartDrawer config={config()} />
        </div>
      </Loading>
    </Errored>
  );
}
