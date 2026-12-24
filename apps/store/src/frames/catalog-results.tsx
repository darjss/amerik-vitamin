import type { StoreProductCard } from "@amerik/contracts";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";

import { missingStrength } from "../lib/search-results";
import { FACEBOOK_PAGE_URL } from "../lib/seo";
import { TextLink } from "../ui/Button";
import { Patch } from "../ui/Patch";
import { StaticProductCard } from "./frame-helpers";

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
            fallback={
              <TextLink href={FACEBOOK_PAGE_URL} target="_blank" rel="noopener noreferrer">
                Facebook-ээр асуух
              </TextLink>
            }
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
      <div class="mt-6 grid grid-cols-2 gap-x-3.5 gap-y-6.5 md:grid-cols-4 md:gap-x-6 md:gap-y-8.5">
        <For each={props.products} keyed={(product) => product.id}>
          {(product, index) => (
            <StaticProductCard product={product()} priority={index() === 0} eager={index() < 4} />
          )}
        </For>
      </div>
    </Show>
  );
}
