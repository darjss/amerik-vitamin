import type { StoreConfigView } from "@amerik/contracts";
import { useLocation } from "@solidjs/router";
import { dynamic } from "@solidjs/web";
import { createEffect, createSignal, Errored, lazy, Loading, Show } from "solid-js";

import { catalogFrame, catalogResultsFrame } from "../frames/catalog-frame";
import type { CartProductSeed } from "../lib/cart";
import { parseCartProductSeedJson, useCart } from "../lib/cart";
import { Cover } from "./Cover";
import { Header } from "./Header";
import { CatalogSkeleton, Problem } from "./Problem";

const Finder = lazy(() => import("./Finder").then((mod) => ({ default: mod.Finder })));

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

export function AddToCartButton(props: { product: CartProductSeed }) {
  const cart = useCart();

  return (
    <button
      type="button"
      onClick={() => {
        cart.addItem(props.product, 1);
        cart.openCart();
      }}
      class="inline-flex h-8 shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-ink px-2.5 text-[12px] font-semibold text-surface transition hover:bg-ink/85 active:scale-[0.97] sm:px-3"
    >
      + Сагс
    </button>
  );
}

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
      {saved() ? "♥" : "♡"}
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
            <button
              type="button"
              onClick={props.onClear}
              class="mt-4 inline-flex h-9 items-center justify-center rounded-full border border-line bg-canvas px-4 text-[13px] font-semibold text-ink"
            >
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
  const location = useLocation();
  const [help, setHelp] = createSignal(false);
  const [query, setQuery] = createSignal("");

  const Frame = dynamic(() =>
    catalogFrame({
      activeCategorySlug: props.activeCategorySlug ?? null,
      activeBrandSlug: props.activeBrandSlug ?? null,
      page: Number(location.query.page ?? 1),
    }),
  );

  const debouncedQuery = () => (query().trim().length >= 2 ? query().trim() : "");

  const handleCatalogClick = (event: MouseEvent) => {
    const target =
      event.target instanceof Element
        ? event.target.closest<HTMLButtonElement>("[data-cart-seed]")
        : null;

    const _list =
      event.target instanceof Element && event.target.closest("[data-list]")
        ? cart.setListOpen(true)
        : undefined;

    const seed = target ? parseSeedAttribute(target.getAttribute("data-cart-seed")) : undefined;

    const _added = seed ? (cart.addItem(seed, 1), cart.openCart()) : undefined;
  };

  return (
    <div
      data-searching={debouncedQuery().length >= 2 ? "true" : undefined}
      onClick={handleCatalogClick}
    >
      <Errored fallback={() => <Problem />}>
        <Loading fallback={<CatalogSkeleton />}>
          <Frame
            header={(slotProps) => (
              <Header config={slotProps.config} beforeCutoff={slotProps.beforeCutoff} />
            )}
            save={(slot) => <SaveButton slug={slot.slug} />}
            cover={(slot) => <Cover issues={slot.issues} />}
            help={() => (
              <>
                <button type="button" class="help" onClick={() => setHelp(true)}>
                  Тусламж хэрэгтэй юу?
                </button>
                <Show when={help()}>
                  <Loading fallback={null}>
                    <Finder close={() => setHelp(false)} />
                  </Loading>
                </Show>
              </>
            )}
            search={() => (
              <div class="w-full">
                <label for="store-search" class="sr-only">
                  Бүтээгдэхүүн хайх
                </label>
                <input
                  id="store-search"
                  type="search"
                  value={query()}
                  onInput={(event) => {
                    setQuery(event.currentTarget.value);
                  }}
                  placeholder="Нэр, брэнд, хэмжээгээр хайх…"
                  class="h-12 w-full rounded-full border border-ink bg-surface/40 px-4 text-[16px] text-ink placeholder:text-ink-muted/80 focus:border-ink/40 focus:outline-none sm:text-[14px]"
                />
              </div>
            )}
            results={() => (
              <Show when={debouncedQuery().length >= 2}>
                <SearchResultsFrame
                  activeCategorySlug={props.activeCategorySlug}
                  activeBrandSlug={props.activeBrandSlug}
                  searchQuery={debouncedQuery()}
                  onClear={() => {
                    setQuery("");
                  }}
                />
              </Show>
            )}
            cartDrawer={(slotProps) => <LazyCartDrawer config={slotProps.config} />}
          />
        </Loading>
      </Errored>
    </div>
  );
}
