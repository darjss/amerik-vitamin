import { money } from "@amerik/sdk/format";
import { For, Show } from "solid-js";

import mark from "../assets/print/mark.svg";
import { POLICY_LINKS } from "../lib/seo";
import type { CutoffConfig } from "../lib/store-format";
import { formatCutoffTime } from "../lib/store-format";

type FooterConfig = CutoffConfig & {
  readonly deliveryFee: number;
};

export function Footer(props: { config?: FooterConfig }) {
  return (
    <footer class="imprint">
      <div class="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-8 text-[13px] text-ink-muted sm:px-6">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div class="flex items-center gap-2.5">
            <img
              src={mark}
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

        <nav
          aria-label="Мэдээлэл"
          class="flex flex-wrap gap-x-4 gap-y-2 border-t border-line/70 pt-4"
        >
          <For each={POLICY_LINKS} keyed={(link) => link.href}>
            {(link) => (
              <a
                href={link().href}
                class="text-[12.5px] text-ink-muted no-underline transition hover:text-ink"
              >
                {link().label}
              </a>
            )}
          </For>
        </nav>
      </div>
      <a href="/">
        <img class="mast" width="1000" height="248" src="/print/mast.svg" alt="Amerik Vitamin" />
      </a>
    </footer>
  );
}
