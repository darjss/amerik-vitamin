import type { StoreConfigView } from "@amerik/contracts";
import * as DateTime from "effect/DateTime";
import { createMemo, Show } from "solid-js";

import { runEffect } from "../api/solid-effect";
import { useCart } from "../cart";
import { formatCutoffTime, isBeforeCutoff } from "../format";

export function Header(props: { config?: StoreConfigView }) {
  const cart = useCart();
  const now = createMemo(() => runEffect(DateTime.nowAsDate));

  const bottleCount = () => cart.state.items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <header class="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur-md">
      <div class="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <a href="/" class="flex min-w-0 items-center gap-2.5 text-ink no-underline">
          <img
            src="/logo.png"
            alt="Amerik Vitamin"
            width={30}
            height={30}
            class="h-7.5 w-7.5 shrink-0 rounded-full border border-line bg-surface object-cover"
          />
          <span class="truncate text-[15px] font-bold tracking-tight">Amerik Vitamin</span>
        </a>

        <div class="flex shrink-0 items-center gap-2.5">
          <Show when={props.config}>
            {(config) => (
              <span
                class={
                  isBeforeCutoff(config(), now())
                    ? "hidden items-center gap-1.5 rounded-full border border-accent/25 bg-accent-soft px-2.5 py-1 text-[12px] font-medium text-accent sm:inline-flex"
                    : "hidden items-center gap-1.5 rounded-full border border-line bg-canvas px-2.5 py-1 text-[12px] font-medium text-ink-muted sm:inline-flex"
                }
              >
                <span class="h-1.5 w-1.5 rounded-full bg-current" />
                {isBeforeCutoff(config(), now())
                  ? `${formatCutoffTime(config())} хүртэл өнөөдөр хүргэнэ`
                  : `${formatCutoffTime(config())} өнгөрсөн · маргааш хүргэнэ`}
              </span>
            )}
          </Show>

          <button
            type="button"
            onClick={() => cart.openCart()}
            aria-label="Сагс нээх"
            class="inline-flex h-9 items-center gap-2 rounded-full border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink transition active:scale-[0.98]"
          >
            <span>Сагс</span>
            <span
              class={
                bottleCount() > 0
                  ? "inline-flex min-w-5 items-center justify-center rounded-full bg-ink px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-surface"
                  : "inline-flex min-w-5 items-center justify-center rounded-full bg-canvas px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-ink-muted"
              }
            >
              {bottleCount()}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
