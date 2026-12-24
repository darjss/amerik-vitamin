import type { StoreConfigView } from "@amerik/contracts";
import { useLocation, useNavigate } from "@solidjs/router";
import { dynamic } from "@solidjs/web";
import { createEffect, createSignal, Errored, lazy, Loading, Show } from "solid-js";

import { catalogResultsFrame } from "../frames/catalog-frame";
import { readCatalogFrame } from "../frames/reads";
import { parseCartProductSeedJson, useCart } from "../lib/cart";
import { hasUnpaidOrders } from "../lib/device-store";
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

const WelcomePatch = lazy(() =>
  import("./WelcomeBack").then((mod) => ({ default: mod.WelcomePatch })),
);

function WelcomeBack(props: { config: StoreConfigView }) {
  const cart = useCart();

  const returning = () => {
    const filled = cart.count() > 0;

    return cart.ready() && (hasUnpaidOrders() || (cart.expectedFilled && filled));
  };

  return (
    <Show when={returning()}>
      <Errored fallback={() => null}>
        <Loading fallback={null}>
          <WelcomePatch config={props.config} />
        </Loading>
      </Errored>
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
        <Frame
          header={() => <Header />}
          welcome={(slotProps) => <WelcomeBack config={slotProps.config} />}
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

                          return location.query.q
                            ? navigate(location.pathname, { scroll: false })
                            : undefined;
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
      </Errored>
    </div>
  );
}
