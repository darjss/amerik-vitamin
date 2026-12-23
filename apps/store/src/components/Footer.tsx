import { money } from "@amerik/sdk/format";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";

import { HELP_LINKS, PAY_LOGOS, SHOP_LINKS } from "../lib/navigation";
import { FACEBOOK_PAGE_URL, INSTAGRAM_URL, SUPPORT_EMAIL } from "../lib/seo";
import type { CutoffConfig } from "../lib/store-format";
import { formatCutoffTime } from "../lib/store-format";
import { Heading } from "../ui/Text";
import { Art } from "./Art";

type FooterConfig = CutoffConfig & {
  readonly deliveryFee: number;
};

const LINK = "block py-1.5 text-base hover:underline";

function FooterGroup(props: { title: string; children: JSX.Element }) {
  return (
    <nav aria-label={props.title}>
      <Heading size="label">{props.title}</Heading>
      <ul class="mt-1">{props.children}</ul>
    </nav>
  );
}

function FooterLinks(props: {
  links: ReadonlyArray<{ readonly href: string; readonly label: string }>;
}) {
  return (
    <For each={props.links} keyed={false}>
      {(link) => (
        <li>
          <a class={LINK} href={link().href}>
            {link().label}
          </a>
        </li>
      )}
    </For>
  );
}

export function Footer(props: { config?: FooterConfig; bare?: boolean }) {
  return (
    <footer class="relative mt-16 overflow-clip">
      <Show when={!props.bare}>
        <div class="signoff relative h-82 overflow-clip text-center">
          <p class="pt-6 font-hand text-4xl leading-none font-bold">
            Ирсэнд баярлалаа.
            <br />
            <span class="text-accent">Дахиад ирээрэй!</span>
          </p>
          <Art
            name="s6"
            width={300}
            height={214}
            class="grow absolute bottom-22 left-1/2 -ml-18.5 w-37"
          />
          <div class="meadow absolute inset-x-0 -bottom-7.5 h-43" />
        </div>
      </Show>
      <div class="relative bg-canvas pt-7 pb-28 md:pb-10">
        <div class="mx-auto max-w-shell px-4">
          <div class="grid grid-cols-2 gap-x-4.5 gap-y-6.5 md:grid-cols-4">
            <FooterGroup title="Бараа">
              <FooterLinks links={SHOP_LINKS} />
            </FooterGroup>
            <FooterGroup title="Тусламж">
              <FooterLinks links={HELP_LINKS} />
            </FooterGroup>
            <FooterGroup title="Холбоо барих">
              <li>
                <a class={LINK} href={FACEBOOK_PAGE_URL} target="_blank" rel="noopener noreferrer">
                  Facebook, Messenger
                </a>
              </li>
              <li>
                <a class={LINK} href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer">
                  Instagram
                </a>
              </li>
              <li>
                <a class={[LINK, "break-all"]} href={`mailto:${SUPPORT_EMAIL}`}>
                  {SUPPORT_EMAIL}
                </a>
              </li>
            </FooterGroup>
            <div>
              <Heading size="label">Хүргэлт, төлбөр</Heading>
              <Show when={props.config}>
                {(config) => (
                  <p class="mt-2 text-base leading-relaxed">
                    Хүргэлт {money(config().deliveryFee)}.<br />
                    {formatCutoffTime(config())}-аас өмнө төлбөл өнөөдөр хүргэлтэд гарна.
                  </p>
                )}
              </Show>
              <Show when={!props.bare}>
                <div class="mt-2.5 flex flex-wrap gap-2">
                  <For each={PAY_LOGOS} keyed={false}>
                    {(logo) => (
                      <img
                        src={logo().src}
                        alt={logo().name}
                        width={36}
                        height={36}
                        loading="lazy"
                        decoding="async"
                        class="size-9 rounded-cloth transition-transform duration-200 ease-spring hover:-translate-y-1 hover:rotate-6"
                      />
                    )}
                  </For>
                </div>
              </Show>
            </div>
          </div>
          <div class="mt-8 border-t-2 border-dashed border-line pt-4 text-sm text-ink-muted">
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
