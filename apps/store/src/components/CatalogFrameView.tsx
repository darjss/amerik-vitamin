import { dynamic } from "@solidjs/web";
import { createSignal, Errored, Loading, Show } from "solid-js";

import { catalogFrame, catalogResultsFrame } from "../frames/catalog-frame";
import type { CartProductSeed } from "../lib/cart";
import { useCart } from "../lib/cart";
import { CartDrawer } from "./CartDrawer";
import { Header } from "./Header";
import { CatalogSkeleton, Problem } from "./Problem";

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
          cardAction={(slotProps) => <AddToCartButton product={slotProps.product} />}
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

export function CatalogFrameView(props: {
  heading?: string;
  subtitle?: string;
  activeCategorySlug?: string;
  activeBrandSlug?: string;
}) {
  const [query, setQuery] = createSignal("");

  const Frame = dynamic(() =>
    catalogFrame({
      heading: props.heading ?? null,
      subtitle: props.subtitle ?? null,
      activeCategorySlug: props.activeCategorySlug ?? null,
      activeBrandSlug: props.activeBrandSlug ?? null,
    }),
  );

  const debouncedQuery = () => (query().trim().length >= 2 ? query().trim() : "");

  return (
    <div data-searching={debouncedQuery().length >= 2 ? "true" : undefined}>
      <Errored fallback={() => <Problem />}>
        <Loading fallback={<CatalogSkeleton />}>
          <Frame
            header={(slotProps) => (
              <Header config={slotProps.config} beforeCutoff={slotProps.beforeCutoff} />
            )}
            search={() => (
              <div class="w-full sm:w-80">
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
                  placeholder="Хайх: магни, d3, омега, b12..."
                  class="h-10 w-full rounded-full border border-line bg-surface px-4 text-[16px] text-ink placeholder:text-ink-muted/80 focus:border-ink/40 focus:outline-none sm:text-[14px]"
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
            cardAction={(slotProps) => <AddToCartButton product={slotProps.product} />}
            cartDrawer={(slotProps) => <CartDrawer config={slotProps.config} />}
          />
        </Loading>
      </Errored>
    </div>
  );
}
