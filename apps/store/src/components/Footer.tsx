import { money } from "@amerik/sdk/format";
import { For, Show } from "solid-js";

import { HELP_LINKS, PAY_LOGOS, SHOP_LINKS } from "../lib/navigation";
import { FACEBOOK_PAGE_URL, INSTAGRAM_URL, SUPPORT_EMAIL } from "../lib/seo";
import type { CutoffConfig } from "../lib/store-format";
import { formatCutoffTime } from "../lib/store-format";
import { Art } from "./Art";

type FooterConfig = CutoffConfig & {
  readonly deliveryFee: number;
};

function FooterLinks(props: {
  title: string;
  links: ReadonlyArray<{ readonly href: string; readonly label: string }>;
}) {
  return (
    <nav aria-label={props.title}>
      <h2>{props.title}</h2>
      <ul class="mt-1">
        <For each={props.links} keyed={false}>
          {(link) => (
            <li>
              <a href={link().href}>{link().label}</a>
            </li>
          )}
        </For>
      </ul>
    </nav>
  );
}

export function Footer(props: { config?: FooterConfig; bare?: boolean }) {
  return (
    <footer class="imprint">
      <Show when={!props.bare}>
        <div class="signoff">
          <p class="hand">
            Ирсэнд баярлалаа.
            <br />
            <span>Дахиад ирээрэй!</span>
          </p>
          <Art name="s6" width={300} height={214} class="peek grow" />
          <div class="meadow" />
        </div>
      </Show>
      <div class="foot">
        <div class="shell">
          <div class="foot-cols">
            <FooterLinks title="Бараа" links={SHOP_LINKS} />
            <FooterLinks title="Тусламж" links={HELP_LINKS} />
            <div>
              <h2>Холбоо барих</h2>
              <ul class="mt-1">
                <li>
                  <a href={FACEBOOK_PAGE_URL} target="_blank" rel="noopener noreferrer">
                    Facebook, Messenger
                  </a>
                </li>
                <li>
                  <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer">
                    Instagram
                  </a>
                </li>
                <li>
                  <a href={`mailto:${SUPPORT_EMAIL}`} class="break-all">
                    {SUPPORT_EMAIL}
                  </a>
                </li>
              </ul>
            </div>
            <div>
              <h2>Хүргэлт, төлбөр</h2>
              <Show when={props.config}>
                {(config) => (
                  <p class="mt-2 text-[15px] leading-relaxed">
                    Хүргэлт {money(config().deliveryFee)}.<br />
                    {formatCutoffTime(config())}-аас өмнө төлбөл өнөөдөр хүргэлтэд гарна.
                  </p>
                )}
              </Show>
              <Show when={!props.bare}>
                <div class="foot-pay">
                  <For each={PAY_LOGOS} keyed={false}>
                    {(logo) => (
                      <img
                        src={logo().src}
                        alt={logo().name}
                        width={36}
                        height={36}
                        loading="lazy"
                        decoding="async"
                      />
                    )}
                  </For>
                </div>
              </Show>
            </div>
          </div>
          <div class="mt-8 border-t-2 border-dashed border-line pt-4 text-[14px] text-ink-muted">
            <p>АНУ-аас импортолсон хүнсний нэмэлт бүтээгдэхүүн. Эм биш.</p>
            <p class="mt-2 flex flex-wrap gap-x-4">
              <span>Amerik Vitamin</span>
              <a href="/privacy-policy">Нууцлал</a>
              <a href="/terms-of-service">Үйлчилгээний нөхцөл</a>
            </p>
          </div>
        </div>
      </div>
    </footer>
  );
}
