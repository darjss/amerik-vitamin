import { useLocation } from "@solidjs/router";
import { createSignal, For, lazy, Loading, Show } from "solid-js";

import { useCart } from "../lib/cart";
import { SHOP_LINKS } from "../lib/navigation";
import { Art } from "./Art";
import { SearchForm } from "./SearchForm";

const Saved = lazy(() => import("./Saved").then((mod) => ({ default: mod.Saved })));

const Finder = lazy(() => import("./Finder").then((mod) => ({ default: mod.Finder })));

const Menu = lazy(() => import("./Menu").then((mod) => ({ default: mod.Menu })));

export function Header(props: { bare?: boolean }) {
  const cart = useCart();
  const location = useLocation();
  const [menu, setMenu] = createSignal<"browse" | "search">();

  return (
    <>
      <header class="topbar">
        <div class="topbar-row">
          <button type="button" class="icon" aria-label="Цэс" onClick={() => setMenu("browse")}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 6h18M3 12h18M3 18h12" />
            </svg>
          </button>
          <a href="/" class="mr-auto">
            <Art name="patch-small" width={312} height={177} alt="Amerik Vitamin" eager />
          </a>
          <SearchForm field="header-search" />
          <button
            type="button"
            class="icon find-icon"
            aria-label="Хайх"
            onClick={() => setMenu("search")}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="10" cy="10" r="7" />
              <path d="m15 15 6 6" />
            </svg>
          </button>
          <button
            type="button"
            class="icon"
            aria-label="Хадгалсан бараа"
            onClick={() => cart.setListOpen(true)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 21C9 18 2 14 2 8a5.2 5.2 0 0 1 10-2 5.2 5.2 0 0 1 10 2c0 6-7 10-10 13Z" />
            </svg>
            <Show when={cart.saved().length > 0}>
              <b>{cart.saved().length}</b>
            </Show>
          </button>
          <button
            type="button"
            class="icon"
            data-bag=""
            aria-label={`Сагс, ${cart.count()} ширхэг`}
            onClick={() => cart.openCart()}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 9h16l1 12H3zM8 12V7a4 4 0 0 1 8 0v5" />
            </svg>
            <Show when={cart.count()} keyed>
              {(count) => <b class="bump">{count}</b>}
            </Show>
          </button>
        </div>
        <Show when={!props.bare}>
          <nav class="strip no-scrollbar" aria-label="Ангилал">
            <For each={SHOP_LINKS} keyed={false}>
              {(link) => (
                <a
                  href={link().href}
                  aria-current={location.pathname === link().href ? "page" : undefined}
                >
                  {link().label}
                </a>
              )}
            </For>
          </nav>
        </Show>
      </header>
      <Show when={menu()}>
        {(mode) => (
          <Loading fallback={null}>
            <Menu search={mode() === "search"} close={() => setMenu(undefined)} />
          </Loading>
        )}
      </Show>
      <Show when={cart.listOpen()}>
        <Loading fallback={null}>
          <Saved />
        </Loading>
      </Show>
      <Show when={cart.helpOpen()}>
        <Loading fallback={null}>
          <Finder close={() => cart.setHelpOpen(false)} />
        </Loading>
      </Show>
    </>
  );
}
