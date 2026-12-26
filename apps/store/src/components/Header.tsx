import { useLocation } from "@solidjs/router";
import { createSignal, For, lazy, onSettled, Show } from "solid-js";

import { readMenuShelves } from "../frames/reads";
import { warmAfterLoad } from "../lib/after-load";
import { useCart } from "../lib/cart";
import { SHOP_LINKS } from "../lib/navigation";
import { IconButton } from "../ui/Button";
import { Art } from "./Art";
import { BagButton } from "./BagButton";
import { LazyPart } from "./Problem";
import { SearchDoor } from "./SearchDoor";
import { SearchForm } from "./SearchForm";

const Finder = lazy(() => import("./Finder").then((mod) => ({ default: mod.Finder })));

const loadMenu = () => import("./Menu");

const Menu = lazy(() => loadMenu().then((mod) => ({ default: mod.Menu })));

const KIND_ROW = SHOP_LINKS.filter((link) => link.href !== "/c/all");

const TUCK_AFTER = 120;

const SCROLL_NOISE = 8;

export function Header(props: { bare?: boolean }) {
  const cart = useCart();
  const location = useLocation();
  const [menu, setMenu] = createSignal(false);
  const [tucked, setTucked] = createSignal(false);
  let knock!: (event: Event) => void;

  onSettled(() => {
    warmAfterLoad(() => Promise.all([loadMenu(), readMenuShelves()]));

    let last = window.scrollY;

    const onScroll = () => {
      const now = window.scrollY;

      const _moved =
        Math.abs(now - last) > SCROLL_NOISE
          ? (setTucked(now > last && now > TUCK_AFTER), (last = now))
          : undefined;
    };

    window.addEventListener("scroll", onScroll, { passive: true });

    return () => window.removeEventListener("scroll", onScroll);
  });

  return (
    <>
      <header
        class={[
          "sticky top-0 z-30 bg-canvas pb-1 shadow-lift transition-transform duration-200 ease-out max-md:has-focus-visible:translate-y-0",
          { "max-md:-translate-y-20": tucked() },
        ]}
      >
        <div class="border-b-2 border-dashed border-line">
          <div class="mx-auto flex max-w-shell items-center gap-1.5 px-2.5 py-0.5 md:gap-3 md:px-4 md:py-1">
            <IconButton aria-label="Цэс" onClick={() => setMenu(true)}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M3 6h18M3 12h18M3 18h12" />
              </svg>
            </IconButton>
            <a
              href="/"
              class={[
                "flex-none transition-transform duration-300 ease-spring hover:-rotate-3",
                { "max-xl:mr-auto": !props.bare, "mr-auto": props.bare },
              ]}
            >
              <Art
                name="patch-small"
                width={312}
                height={177}
                alt="Amerik Vitamin"
                eager
                class="h-auto w-20 md:w-23"
              />
            </a>
            <Show when={!props.bare}>
              <nav
                class="hidden flex-1 text-base font-semibold whitespace-nowrap xl:flex"
                aria-label="Ангилал"
              >
                <For each={KIND_ROW} keyed={false}>
                  {(link) => (
                    <a
                      class="flex h-11 min-w-11 items-center justify-center px-2 decoration-thread decoration-wavy decoration-2 underline-offset-4 hover:underline aria-[current=page]:underline"
                      href={link().href}
                      aria-current={location.pathname === link().href ? "page" : undefined}
                    >
                      {link().label}
                    </a>
                  )}
                </For>
              </nav>
            </Show>
            <div class={["hidden md:block", props.bare ? "w-90" : "w-90 xl:w-66"]}>
              <SearchForm field="header-search" value={String(location.query.q ?? "")} />
            </div>
            <IconButton
              class="md:hidden"
              aria-label="Хайх"
              data-search-door=""
              onClick={(event) => knock(event)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="10" cy="10" r="7" />
                <path d="m15 15 6 6" />
              </svg>
            </IconButton>
            <BagButton />
          </div>
        </div>
      </header>
      <Show when={menu()}>
        <LazyPart onClose={() => setMenu(false)}>
          <Menu close={() => setMenu(false)} />
        </LazyPart>
      </Show>
      <SearchDoor
        ref={(onKnock) => {
          knock = onKnock;
        }}
      />
      <Show when={cart.helpOpen()}>
        <LazyPart onClose={() => cart.setHelpOpen(false)}>
          <Finder close={() => cart.setHelpOpen(false)} />
        </LazyPart>
      </Show>
    </>
  );
}
