import { money } from "@amerik/sdk/format";
import { Show } from "solid-js";

import type { CutoffConfig } from "../lib/store-format";
import { formatCutoffTime } from "../lib/store-format";

type FooterConfig = CutoffConfig & {
  readonly deliveryFee: number;
};

export function Footer(props: { config?: FooterConfig }) {
  return (
    <footer class="mt-14 border-t border-line bg-surface">
      <div class="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-[13px] text-ink-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div class="flex items-center gap-2.5">
          <img
            src="/logo.png"
            alt="Amerik Vitamin"
            width={24}
            height={24}
            class="h-6 w-6 rounded-full border border-line bg-surface object-cover"
          />
          <span class="font-semibold text-ink">Amerik Vitamin</span>
          <span>· АНУ-аас импортлосон бүтээгдэхүүн</span>
        </div>

        <Show when={props.config}>
          {(config) => (
            <div class="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
              <span>Хүргэлт: {money(config().deliveryFee)}</span>
              <span>Өдөр бүр {formatCutoffTime(config())} хүртэл захиалсан бол өнөөдөр</span>
            </div>
          )}
        </Show>
      </div>
    </footer>
  );
}
