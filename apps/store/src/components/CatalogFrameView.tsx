import type { StoreConfigView } from "@amerik/contracts";
import { useLocation, useNavigate } from "@solidjs/router";
import { dynamic } from "@solidjs/web";
import { createEffect, createSignal, Errored, lazy, Loading, Show } from "solid-js";

import { catalogResultsFrame } from "../frames/catalog-frame";
import { readCatalogFrame } from "../frames/reads";
import { parseCartProductSeedJson, useCart } from "../lib/cart";
import { sewAndHop } from "../lib/quick-add";
import { CartBar } from "./CartBar";
import { Header } from "./Header";
import { Button } from "../ui/Button";
import { ShelfLoader } from "../ui/Loader";
import { recover } from "./Crash";
import { LazyPart, LoadProblem } from "./Problem";
import { SEARCH_INPUT, SearchBox } from "./SearchForm";

const DeferredCartDrawer = lazy(() =>
  import("./CartDrawer").then((mod) => ({ default: mod.CartDrawer })),
);

export function LazyCartDrawer(props: { config?: StoreConfigView }) {
  const cart = useCart();
  const [opened, setOpened] = createSignal(false);

  createEffect(
    () => cart.state.open,
    (open) => {
      const _latched = open ? setOpened(true) : undefined;
    },
  );

  return (
    <Show when={opened()}>
      <LazyPart
        onClose={() => {
          cart.closeCart();
          setOpened(false);
        }}
      >
        <DeferredCartDrawer config={props.config} />
      </LazyPart>
    </Show>
  );
}

const parseSeedAttribute = (raw: string | null) =>
  raw ? parseCartProductSeedJson(raw) : undefined;

export const useQuickAdd = () => {
  const cart = useCart();

  return (event: MouseEvent) => {
    const origin = event.target instanceof Element ? event.target : undefined;
    const adder = origin?.closest<HTMLButtonElement>("[data-cart-seed]");
    const seed = adder ? parseSeedAttribute(adder.getAttribute("data-cart-seed")) : undefined;

    return adder && seed ? (cart.addItem(seed, 1), sewAndHop(adder)) : undefined;
  };
};

const jumpSun = (event: MouseEvent) => {
  const sun =
    event.target instanceof Element ? event.target.closest<HTMLElement>("[data-jump]") : undefined;

  return sun
    ? (sun.classList.add("jump"), void setTimeout(() => sun.classList.remove("jump"), 800))
    : undefined;
};

export function SaveButton(props: { slug: string }) {
  const cart = useCart();
  const saved = () => cart.saved().includes(props.slug);

  return (
    <button
      class="grid size-11 flex-none place-items-center transition-transform duration-300 ease-spring hover:scale-110 aria-pressed:-rotate-12 aria-pressed:scale-115 aria-pressed:text-thread"
      type="button"
      aria-label="Хадгалах"
      aria-pressed={saved() ? "true" : "false"}
      onClick={() => cart.toggleSaved(props.slug)}
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        class="w-6 stroke-current stroke-2"
        fill={saved() ? "currentColor" : "none"}
      >
        <path d="M12 21C9 18 2 14 2 8a5.2 5.2 0 0 1 10-2 5.2 5.2 0 0 1 10 2c0 6-7 10-10 13Z" />
      </svg>
    </button>
  );
}

function SearchResultsFrame(props: {
  activeCategorySlug?: string;
  activeBrandSlug?: string;
  searchQuery: string;
  onClear: () => void;
}) {
  const Results = dynamic(() =>
    catalogResultsFrame({
      activeCategorySlug: props.activeCategorySlug ?? null,
      activeBrandSlug: props.activeBrandSlug ?? null,
      searchQuery: props.searchQuery,
    }),
  );

  return (
    <Loading fallback={<ShelfLoader />}>
      <Results
        save={(slot) => <SaveButton slug={slot.slug} />}
        clearSearch={() => (
          <Button tone="ink" class="mt-4" onClick={() => props.onClear()}>
            Хайлт цэвэрлэх
          </Button>
        )}
      />
    </Loading>
  );
}

export function CatalogFrameView(props: { activeCategorySlug?: string; activeBrandSlug?: string }) {
  const cart = useCart();
  const quickAdd = useQuickAdd();
  const location = useLocation();
  const navigate = useNavigate();
  const [query, setQuery] = createSignal(() => String(location.query.q ?? ""));
  const [searchAttempt, setSearchAttempt] = createSignal(1);

  const Frame = dynamic(() =>
    readCatalogFrame({
      activeCategorySlug: props.activeCategorySlug ?? null,
      activeBrandSlug: props.activeBrandSlug ?? null,
      page: Number(location.query.page ?? 1),
    }),
  );

  const activeQuery = () => (query().trim().length >= 2 ? query().trim() : "");

  return (
    <div
      data-searching={activeQuery() ? "true" : undefined}
      onClick={(event) => {
        quickAdd(event);
        jumpSun(event);
      }}
    >
      <Errored fallback={(_error, retry) => <LoadProblem retry={() => recover(retry)} />}>
        <Loading fallback={<ShelfLoader />}>
          <Frame
            header={() => <Header />}
            save={(slot) => <SaveButton slug={slot.slug} />}
            help={() => (
              <Button class="w-full" onClick={() => cart.setHelpOpen(true)}>
                Сонгоход тусална уу
              </Button>
            )}
            search={() => (
              <div class="max-w-xl md:hidden">
                <SearchBox>
                  <label for="store-search" class="sr-only">
                    Бараа хайх
                  </label>
                  <input
                    id="store-search"
                    type="search"
                    class={SEARCH_INPUT}
                    value={query()}
                    onInput={(event) => {
                      setQuery(event.currentTarget.value);
                    }}
                    placeholder="Нэр, брэнд, хэмжээ"
                  />
                </SearchBox>
              </div>
            )}
            results={() => (
              <Show when={activeQuery()}>
                {(searchQuery) => (
                  <Show when={searchAttempt()} keyed>
                    {(attempt) => (
                      <Errored
                        fallback={() => (
                          <LoadProblem
                            message="Хайлт ачаалсангүй"
                            retry={() => setSearchAttempt(attempt + 1)}
                          />
                        )}
                      >
                        <SearchResultsFrame
                          activeCategorySlug={props.activeCategorySlug}
                          activeBrandSlug={props.activeBrandSlug}
                          searchQuery={searchQuery()}
                          onClear={() => {
                            setQuery("");
                            navigate(location.pathname, { scroll: false });
                          }}
                        />
                      </Errored>
                    )}
                  </Show>
                )}
              </Show>
            )}
            cartDrawer={(slotProps) => (
              <>
                <Show when={slotProps.config}>{(config) => <CartBar config={config()} />}</Show>
                <LazyCartDrawer config={slotProps.config} />
              </>
            )}
          />
        </Loading>
      </Errored>
    </div>
  );
}
