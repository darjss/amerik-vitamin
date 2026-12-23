import type { StoreConfigView } from "@amerik/contracts";
import { useLocation } from "@solidjs/router";
import { dynamic } from "@solidjs/web";
import { createEffect, createSignal, Errored, lazy, Loading, Show } from "solid-js";

import { catalogFrame, catalogResultsFrame } from "../frames/catalog-frame";
import { parseCartProductSeedJson, useCart } from "../lib/cart";
import { sewAndHop } from "../lib/quick-add";
import { CartBar } from "./CartBar";
import { Header } from "./Header";
import { CatalogSkeleton, Problem } from "./Problem";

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
      <Loading fallback={null}>
        <DeferredCartDrawer config={props.config} />
      </Loading>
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
      class="heart"
      type="button"
      aria-label="Хадгалах"
      aria-pressed={saved() ? "true" : "false"}
      onClick={() => cart.toggleSaved(props.slug)}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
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
    <Errored fallback={() => <Problem message="Хайлт ачаалж чадсангүй." />}>
      <Loading fallback={<CatalogSkeleton />}>
        <Results
          save={(slot) => <SaveButton slug={slot.slug} />}
          clearSearch={() => (
            <button type="button" onClick={() => props.onClear()} class="inkbtn mt-4">
              Хайлт цэвэрлэх
            </button>
          )}
        />
      </Loading>
    </Errored>
  );
}

export function CatalogFrameView(props: { activeCategorySlug?: string; activeBrandSlug?: string }) {
  const cart = useCart();
  const quickAdd = useQuickAdd();
  const location = useLocation();
  const [query, setQuery] = createSignal(() => String(location.query.q ?? ""));

  const Frame = dynamic(() =>
    catalogFrame({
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
      <Errored fallback={() => <Problem />}>
        <Loading fallback={<CatalogSkeleton />}>
          <Frame
            header={() => <Header />}
            save={(slot) => <SaveButton slug={slot.slug} />}
            help={() => (
              <button type="button" class="cloth w-full" onClick={() => cart.setHelpOpen(true)}>
                Сонгоход тусална уу
              </button>
            )}
            search={() => (
              <div class="search max-w-xl">
                <label for="store-search" class="sr-only">
                  Бараа хайх
                </label>
                <input
                  id="store-search"
                  type="search"
                  value={query()}
                  onInput={(event) => {
                    setQuery(event.currentTarget.value);
                  }}
                  placeholder="Нэр, брэнд, хэмжээ"
                />
              </div>
            )}
            results={() => (
              <Show when={activeQuery()}>
                {(searchQuery) => (
                  <SearchResultsFrame
                    activeCategorySlug={props.activeCategorySlug}
                    activeBrandSlug={props.activeBrandSlug}
                    searchQuery={searchQuery()}
                    onClear={() => setQuery("")}
                  />
                )}
              </Show>
            )}
            cartDrawer={(slotProps) => (
              <>
                <CartBar config={slotProps.config} />
                <LazyCartDrawer config={slotProps.config} />
              </>
            )}
          />
        </Loading>
      </Errored>
    </div>
  );
}
