import type { StoreProductCard } from "@amerik/contracts";
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { missingStrength } from "../lib/search-results";
import { FacebookLink, TextLink } from "../ui/Button";
import { Patch } from "../ui/Patch";
import { ProductGrid } from "./frame-helpers";

export function CatalogResults(props: {
  query: string;
  products: ReadonlyArray<StoreProductCard>;
  found: ReadonlyArray<StoreProductCard>;
  clearSearch: JSX.Element;
}) {
  const missing = () => missingStrength(props.query, props.found);

  return (
    <Show
      when={props.products.length > 0}
      fallback={
        <Patch pad="roomy" class="mt-8">
          <p class="mb-2 text-lg font-bold">
            «{props.query}» {props.found.length > 0 ? "энэ хэсэгт алга." : "манайд алга."}
          </p>
          <Show
            when={props.found.length > 0}
            fallback={<FacebookLink>Facebook-ээр асуух</FacebookLink>}
          >
            <TextLink href={`/c/all?q=${encodeURIComponent(props.query)}`}>
              Бүх бараанаас харах
            </TextLink>
          </Show>
          <div>{props.clearSearch}</div>
        </Patch>
      }
    >
      <Show when={missing()}>
        {(strength) => (
          <p class="mt-6 text-md font-bold">{strength()} тунтай нь манайд алга. Бусад тун:</p>
        )}
      </Show>
      <ProductGrid first class="mt-6" products={props.products} />
    </Show>
  );
}
