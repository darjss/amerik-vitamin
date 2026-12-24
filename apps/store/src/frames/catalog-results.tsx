import type { StoreProductCard } from "@amerik/contracts";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";

import { Patch } from "../ui/Patch";
import { StaticProductCard } from "./frame-helpers";

export function CatalogResults(props: {
  query: string;
  products: ReadonlyArray<StoreProductCard>;
  clearSearch: JSX.Element;
}) {
  return (
    <Show
      when={props.products.length > 0}
      fallback={
        <Patch pad="roomy" class="mt-8">
          <p class="text-lg font-bold">Олдсонгүй</p>
          <p class="mt-1 text-ink-muted">Өөр үгээр хайж үзээрэй.</p>
          <Show when={props.query.length > 0}>{props.clearSearch}</Show>
        </Patch>
      }
    >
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
