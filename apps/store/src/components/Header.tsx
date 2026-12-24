import { useLocation } from "@solidjs/router";
import { createSignal, For, lazy, Show } from "solid-js";

import { useCart } from "../lib/cart";
import { SHOP_LINKS } from "../lib/navigation";
import { IconButton } from "../ui/Button";
import { Art } from "./Art";
import { LazyPart } from "./Problem";
import { SearchForm } from "./SearchForm";

const Saved = lazy(() => import("./Saved").then((mod) => ({ default: mod.Saved })));

const Finder = lazy(() => import("./Finder").then((mod) => ({ default: mod.Finder })));

const Menu = lazy(() => import("./Menu").then((mod) => ({ default: mod.Menu })));

const COUNT =
  "absolute top-0 right-0 min-w-5 rounded-full bg-thread px-1 text-center text-xs leading-5 font-bold text-ink";

export function Header(props: { bare?: boolean }) {
  const cart = useCart();
  const location = useLocation();
  const [menu, setMenu] = createSignal<"browse" | "search">();

  return (
    <>
      <header class="sticky top-0 z-30 bg-canvas shadow-lift">
        <div class="mx-auto flex max-w-shell items-center gap-1.5 px-2.5 py-1.5 md:gap-3.5 md:px-4 md:py-2">
          <IconButton aria-label="Цэс" onClick={() => setMenu("browse")}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 6h18M3 12h18M3 18h12" />
            </svg>
          </IconButton>
          <a href="/" class="mr-auto transition-transform duration-300 ease-spring hover:-rotate-3">
            <Art
              name="patch-small"
              width={312}
              height={177}
              alt="Amerik Vitamin"
              eager
              class="h-auto w-26 md:w-33"
            />
          </a>
          <div class="hidden max-w-lg flex-1 md:mx-auto md:block">
            <SearchForm field="header-search" />
          </div>
          <IconButton class="md:hidden" aria-label="Хайх" onClick={() => setMenu("search")}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="10" cy="10" r="7" />
              <path d="m15 15 6 6" />
            </svg>
          </IconButton>
          <IconButton aria-label="Хадгалсан бараа" onClick={() => cart.setListOpen(true)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 21C9 18 2 14 2 8a5.2 5.2 0 0 1 10-2 5.2 5.2 0 0 1 10 2c0 6-7 10-10 13Z" />
            </svg>
            <Show when={cart.saved().length > 0}>
              <b class={COUNT}>{cart.saved().length}</b>
            </Show>
          </IconButton>
          <IconButton
            data-bag=""
            aria-label={`Сагс, ${cart.count()} ширхэг`}
            onClick={() => cart.openCart()}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 9h16l1 12H3zM8 12V7a4 4 0 0 1 8 0v5" />
            </svg>
            <Show when={cart.count()} keyed>
              {(count) => <b class={[COUNT, "animate-bump"]}>{count}</b>}
            </Show>
          </IconButton>
        </div>
        <Show when={!props.bare}>
          <nav
            class="no-scrollbar mx-auto flex max-w-shell gap-1 overflow-x-auto border-t-2 border-dashed border-line px-2 text-base font-semibold whitespace-nowrap md:justify-center md:text-md"
            aria-label="Ангилал"
          >
            <For each={SHOP_LINKS} keyed={false}>
              {(link) => (
                <a
                  class="p-2.5 decoration-thread decoration-wavy decoration-2 underline-offset-4 hover:underline aria-[current=page]:underline"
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
          <LazyPart onClose={() => setMenu(undefined)}>
            <Menu search={mode() === "search"} close={() => setMenu(undefined)} />
          </LazyPart>
        )}
      </Show>
      <Show when={cart.listOpen()}>
        <LazyPart onClose={() => cart.setListOpen(false)}>
          <Saved />
        </LazyPart>
      </Show>
      <Show when={cart.helpOpen()}>
        <LazyPart onClose={() => cart.setHelpOpen(false)}>
          <Finder close={() => cart.setHelpOpen(false)} />
        </LazyPart>
      </Show>
    </>
  );
}
