import { For, onSettled } from "solid-js";

import { useCart } from "../lib/cart";
import { HELP_LINKS, SHOP_LINKS } from "../lib/navigation";
import { FACEBOOK_PAGE_URL } from "../lib/seo";
import { SearchForm } from "./SearchForm";

export function Menu(props: { search: boolean; close: () => void }) {
  const cart = useCart();
  let dialog!: HTMLDialogElement;

  onSettled(() => {
    dialog.showModal();
  });

  return (
    <dialog
      ref={dialog}
      class="sheet"
      aria-label="Цэс"
      onClose={() => props.close()}
      onClick={(event) => {
        const outside = event.target === dialog;
        const link = event.target instanceof Element && event.target.closest("a") !== null;

        return outside || link ? dialog.close() : undefined;
      }}
    >
      <div class="sheet-head">
        <h2>Цэс</h2>
        <button type="button" class="close" aria-label="Хаах" onClick={() => dialog.close()}>
          ×
        </button>
      </div>
      <div class="menu-body">
        <SearchForm field="menu-search" autofocus={props.search} />
        <button
          type="button"
          class="cloth mt-5 w-full"
          onClick={() => {
            dialog.close();
            cart.setHelpOpen(true);
          }}
        >
          Сонгоход тусална уу
        </button>
        <nav aria-label="Бараа">
          <h3>Бараа</h3>
          <ul>
            <For each={SHOP_LINKS} keyed={false}>
              {(link) => (
                <li>
                  <a href={link().href}>
                    {link().label}
                    <span aria-hidden="true">›</span>
                  </a>
                </li>
              )}
            </For>
          </ul>
        </nav>
        <nav aria-label="Тусламж">
          <h3>Тусламж</h3>
          <ul>
            <li>
              <button
                type="button"
                onClick={() => {
                  dialog.close();
                  cart.setListOpen(true);
                }}
              >
                Хадгалсан бараа
                <span>{cart.saved().length}</span>
              </button>
            </li>
            <For each={HELP_LINKS} keyed={false}>
              {(link) => (
                <li>
                  <a href={link().href}>
                    {link().label}
                    <span aria-hidden="true">›</span>
                  </a>
                </li>
              )}
            </For>
            <li>
              <a href={FACEBOOK_PAGE_URL} target="_blank" rel="noopener noreferrer">
                Facebook-ээр бичих
                <span aria-hidden="true">↗</span>
              </a>
            </li>
          </ul>
        </nav>
      </div>
    </dialog>
  );
}
