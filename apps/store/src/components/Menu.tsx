import type { JSX } from "@solidjs/web";
import { For } from "solid-js";

import { useCart } from "../lib/cart";
import { HELP_LINKS, SHOP_LINKS } from "../lib/navigation";
import { FACEBOOK_PAGE_URL } from "../lib/seo";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { SearchForm } from "./SearchForm";

const ROW =
  "flex min-h-12 w-full items-center justify-between border-b-2 border-dashed border-line text-left text-md font-semibold transition-all duration-200 ease-spring hover:pl-2";

function MenuGroup(props: { title: string; children: JSX.Element }) {
  return (
    <nav aria-label={props.title}>
      <h3 class="mt-6 mb-1 text-sm font-bold text-ink-muted">{props.title}</h3>
      <ul>{props.children}</ul>
    </nav>
  );
}

function MenuLink(props: { href: string; label: string }) {
  return (
    <li>
      <a href={props.href} class={ROW}>
        {props.label}
        <span aria-hidden="true">›</span>
      </a>
    </li>
  );
}

export function Menu(props: { search: boolean; close: () => void }) {
  const cart = useCart();

  return (
    <Dialog side="left" title="Цэс" onClose={() => props.close()}>
      {(close) => (
        <div
          class="overflow-y-auto px-5 pt-4.5 pb-10"
          onClick={(event) =>
            event.target instanceof Element && event.target.closest("a") ? close() : undefined
          }
        >
          <SearchForm field="menu-search" autofocus={props.search} />
          <Button
            class="mt-5 w-full"
            onClick={() => {
              close();
              cart.setHelpOpen(true);
            }}
          >
            Сонгоход тусална уу
          </Button>
          <MenuGroup title="Бараа">
            <For each={SHOP_LINKS} keyed={false}>
              {(link) => <MenuLink href={link().href} label={link().label} />}
            </For>
          </MenuGroup>
          <MenuGroup title="Тусламж">
            <li>
              <button
                type="button"
                class={ROW}
                onClick={() => {
                  close();
                  cart.setListOpen(true);
                }}
              >
                Хадгалсан бараа
                <span>{cart.saved().length}</span>
              </button>
            </li>
            <For each={HELP_LINKS} keyed={false}>
              {(link) => <MenuLink href={link().href} label={link().label} />}
            </For>
            <li>
              <a href={FACEBOOK_PAGE_URL} target="_blank" rel="noopener noreferrer" class={ROW}>
                Facebook-ээр бичих
                <span aria-hidden="true">↗</span>
              </a>
            </li>
          </MenuGroup>
        </div>
      )}
    </Dialog>
  );
}
