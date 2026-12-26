import type { StoreConfigView } from "@amerik/contracts";
import { useLocation, useNavigate } from "@solidjs/router";
import { dynamic } from "@solidjs/web";
import { createEffect, createSignal, Errored, lazy, Loading, Show } from "solid-js";

import { readCatalogFrame, readCatalogResults, shelfInput } from "../frames/reads";
import { parseCartProductSeedJson, useCart } from "../lib/cart";
import { hasUnpaidOrders } from "../lib/device-store";
import { searchWords } from "../lib/search-words";
import { sewAndHop } from "../lib/quick-add";
import { prefetchCartDrawer } from "./BagButton";
import { CartBar } from "./CartBar";
import { Header } from "./Header";
import { Button } from "../ui/Button";
import { ShelfLoader } from "../ui/Loader";
import { recover } from "./Crash";
import { LazyPart, LoadProblem } from "./Problem";
import { SearchForm } from "./SearchForm";
import { SeoHead } from "./SeoHead";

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

const UnpaidPatch = lazy(() =>
  import("./UnpaidPatch").then((mod) => ({ default: mod.UnpaidPatch })),
);

function UnpaidNotice() {
  const cart = useCart();

  return (
    <Show when={cart.ready() && hasUnpaidOrders()}>
      <Errored fallback={() => null}>
        <Loading fallback={null}>
          <UnpaidPatch />
        </Loading>
      </Errored>
    </Show>
  );
}

export const warmCartIfAdder = (event: Event) => {
  const origin = event.target instanceof Element ? event.target : undefined;

  return origin?.closest("[data-cart-seed]") ? prefetchCartDrawer() : undefined;
};

export const useQuickAdd = () => {
  const cart = useCart();

  return (event: MouseEvent) => {
    const origin = event.target instanceof Element ? event.target : undefined;
    const adder = origin?.closest<HTMLButtonElement>("[data-cart-seed]");
    const seed = parseCartProductSeedJson(adder?.dataset.cartSeed ?? "");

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
  const location = useLocation();

  const Results = dynamic(() =>
    readCatalogResults({
      ...shelfInput(location, props.activeCategorySlug, props.activeBrandSlug),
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
  const query = () => String(location.query.q ?? "");
  const [searchAttempt, setSearchAttempt] = createSignal(1);

  const Frame = dynamic(() =>
    readCatalogFrame(shelfInput(location, props.activeCategorySlug, props.activeBrandSlug)),
  );

  const activeQuery = () => searchWords(query());

  return (
    <div
      data-searching={activeQuery() ? "true" : undefined}
      onPointerOver={warmCartIfAdder}
      onTouchStart={warmCartIfAdder}
      onClick={(event) => {
        quickAdd(event);
        jumpSun(event);
      }}
    >
      <Errored fallback={(_error, retry) => <LoadProblem retry={() => recover(retry)} />}>
        <Frame
          head={SeoHead}
          header={() => <Header />}
          unpaid={() => <UnpaidNotice />}
          help={() => (
            <Button class="w-full" onClick={() => cart.setHelpOpen(true)}>
              Сонгоход тусална уу
            </Button>
          )}
          search={() => (
            <div class="max-w-xl md:hidden">
              <SearchForm field="store-search" value={query()} />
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
                        onClear={() => navigate(location.pathname, { scroll: false })}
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
