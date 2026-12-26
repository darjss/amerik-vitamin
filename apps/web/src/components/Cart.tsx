import type { ProductRow } from "@amerik/contracts";
import { money } from "@amerik/sdk";
import { Stepper } from "@amerik/ui";
import { For, Show } from "solid-js";
import MinusIcon from "~icons/ph/minus-bold";
import PlusIcon from "~icons/ph/plus-bold";

import { Tile } from "./Photos";

export type CartProduct = Pick<ProductRow, "id" | "name" | "brand" | "count" | "image" | "price">;

type CartLine<Product> = { readonly product: Product; readonly quantity: number };

export function CartLines<Product extends CartProduct>(props: {
  lines: ReadonlyArray<CartLine<Product>>;
  onAdd: (product: Product, change: number) => void;
}) {
  return (
    <div class="card divide overflow-hidden">
      <For each={props.lines} keyed={(line) => line.product.id}>
        {(line) => (
          <div class="flex items-center gap-3 px-4 py-3">
            <Tile product={line().product} size={52} />
            <div class="min-w-0 flex-1">
              <div class="truncate text-[15px] font-semibold">{line().product.name}</div>
              <div class="num text-[13px] text-ink-2">
                {money(line().product.price * line().quantity)}
              </div>
            </div>
            <Stepper
              size="sm"
              value={line().quantity}
              onDecrement={() => props.onAdd(line().product, -1)}
              onIncrement={() => props.onAdd(line().product, 1)}
              decrementIcon={<MinusIcon class="size-4" />}
              incrementIcon={<PlusIcon class="size-4" />}
            />
          </div>
        )}
      </For>
    </div>
  );
}

export function Cart(props: {
  lines: ReadonlyArray<CartLine<ProductRow>>;
  subtotal: number;
  fee: number;
  walkIn: boolean;
  onAdd: (product: ProductRow, change: number) => void;
}) {
  return (
    <section class="mt-5">
      <div class="mb-2.5 flex items-baseline justify-between">
        <h2 class="h-sec">Сагс</h2>
      </div>
      <Show
        when={props.lines.length > 0}
        fallback={<p class="text-[13.5px] text-ink-2">Дээрээс бараа сонгоно уу</p>}
      >
        <CartLines lines={props.lines} onAdd={props.onAdd} />
        <div class="num mt-3 space-y-1 px-1 text-[14px] text-ink-2">
          <div class="flex justify-between">
            <span>Бараа</span>
            <span class="font-semibold text-ink">{money(props.subtotal)}</span>
          </div>
          <div class="flex justify-between">
            <span>{props.walkIn ? "Хүргэлтгүй" : "Хүргэлт"}</span>
            <span class="font-semibold text-ink">{money(props.fee)}</span>
          </div>
        </div>
      </Show>
    </section>
  );
}
