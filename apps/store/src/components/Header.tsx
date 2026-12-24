import { useLocation } from "@solidjs/router";
import { createSignal, For, lazy, onSettled, Show } from "solid-js";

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

const KIND_ROW = SHOP_LINKS.filter((link) => link.href !== "/c/all");

const TUCK_AFTER = 120;

const SCROLL_NOISE = 8;

export function Header(props: { bare?: boolean }) {
  const cart = useCart();
  const location = useLocation();
  const [menu, setMenu] = createSignal<"browse" | "search">();
  const [tucked, setTucked] = createSignal(false);

  const searched = () => String(location.query.q ?? "");

  const [typed, setTyped] = createSignal(() => {
    const _page = location.pathname;

    return searched();
  });

  onSettled(() => {
    let last = window.scrollY;

    const onScroll = () => {
      const now = window.scrollY;

      const _moved =
        Math.abs(now - last) > SCROLL_NOISE
          ? (setTucked(now > last && now > TUCK_AFTER), (last = now))
          : undefined;
    };

    const onReturn = (event: PageTransitionEvent) =>
      event.persisted ? setTyped(searched()) : undefined;

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pageshow", onReturn);

    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pageshow", onReturn);
    };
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
            <IconButton aria-label="Цэс" onClick={() => setMenu("browse")}>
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
              <SearchForm field="header-search" value={typed()} onInput={setTyped} />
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
        </div>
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
