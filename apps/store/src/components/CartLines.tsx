import type { StoreConfigView } from "@amerik/contracts";
import { money } from "@amerik/sdk/format";
import { isServer } from "@solidjs/web";
import { For, Show } from "solid-js";

import { readBasketAction } from "../frames/store-actions";
import { bundleQuote } from "../lib/bundle-price";
import type { CartApi, CartItem, CartProductSeed } from "../lib/cart";
import { maxQuantity, useCart } from "../lib/cart";
import { replyOrOffline } from "../lib/store-failure";
import { QuantityStepper } from "./QuantityStepper";
import { PhotoPatch } from "../ui/Photo";
import { StoreImage } from "./StoreImage";

const CHECKOUT_CONFIG_TTL_MS = 300_000;

type CachedCheckoutConfig = {
  readonly config: StoreConfigView;
  readonly expiresAt: number;
};

let cachedCheckoutConfig: CachedCheckoutConfig | undefined;

export const rememberCheckoutConfig = (config: StoreConfigView) => {
  const _saved = isServer
    ? undefined
    : (cachedCheckoutConfig = {
        config,
        expiresAt: performance.now() + CHECKOUT_CONFIG_TTL_MS,
      });
};

export const readCachedCheckoutConfig = () =>
  !isServer && cachedCheckoutConfig && cachedCheckoutConfig.expiresAt > performance.now()
    ? cachedCheckoutConfig.config
    : undefined;

const checkItem = (item: CartItem, fresh: CartProductSeed | undefined) => {
  const left = fresh ? maxQuantity(fresh) : 0;
  const was = item.product.price;

  const changes = fresh
    ? [
        left === 0 ? "Дууссан тул сагснаас хаслаа." : [],
        left > 0 && fresh.price !== was
          ? `Үнэ нь ${money(was)} байсан, одоо ${money(fresh.price)} болсон.`
          : [],
        left > 0 && left < item.quantity ? `${left} ширхэг л үлдсэн тул тоог нь багасгалаа.` : [],
      ].flat()
    : ["Одоо зарагдахгүй байгаа тул сагснаас хаслаа."];

  return {
    items: fresh && left > 0 ? [{ product: fresh, quantity: Math.min(item.quantity, left) }] : [],
    notices:
      changes.length > 0
        ? [
            {
              id: item.product.id,
              name: item.product.nameMn,
              href: fresh ? `/p/${fresh.slug}` : undefined,
              text: changes.join(" "),
            },
          ]
        : [],
  };
};

let checking: Promise<void> | undefined;

const checkCart = async (cart: CartApi) => {
  const asked = cart.state.items.map(({ product }) => product.id);
  const reply = asked.length > 0 ? await replyOrOffline(readBasketAction(asked)) : undefined;

  const checked = reply?.ok
    ? cart.state.items.map((item) =>
        asked.includes(item.product.id)
          ? checkItem(
              item,
              reply.products.find(({ id }) => id === item.product.id),
            )
          : { items: [item], notices: [] },
      )
    : undefined;

  const _applied = checked
    ? cart.applyChecked(
        checked.flatMap(({ items }) => items),
        checked
          .toSorted((a, b) => a.items.length - b.items.length)
          .flatMap(({ notices }) => notices),
      )
    : undefined;
};

export const refreshCart = (cart: CartApi) => {
  checking ??= checkCart(cart).finally(() => {
    checking = undefined;
  });

  return checking;
};

export function CartNotices(props: { class?: string }) {
  const cart = useCart();

  return (
    <Show when={cart.state.notices.length > 0}>
      <ul role="status" class={["space-y-2", props.class]}>
        <For each={cart.state.notices} keyed={(notice) => notice.id}>
          {(notice) => (
            <li class="rounded-cloth bg-butter-soft px-4 py-2.5 text-base leading-snug">
              <Show when={notice().href} fallback={<b class="line-clamp-1">{notice().name}</b>}>
                {(href) => (
                  <a href={href()} class="line-clamp-1 font-bold">
                    {notice().name}
                  </a>
                )}
              </Show>
              {notice().text}
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

export function CartLines(props: { config: StoreConfigView }) {
  const cart = useCart();

  return (
    <ul class="divide-y-2 divide-dashed divide-line">
      <For each={cart.state.items} keyed={(item) => item.product.id}>
        {(item) => {
          const quote = () => bundleQuote(item().product.price, item().quantity, props.config);

          return (
            <li class="flex gap-3 py-4">
              <a href={`/p/${item().product.slug}`} class="shrink-0">
                <PhotoPatch frame="thumb" class="h-22 w-18">
                  <StoreImage src={item().product.image ?? undefined} alt="" width={120} eager />
                </PhotoPatch>
              </a>
              <div class="min-w-0 flex-1">
                <a
                  href={`/p/${item().product.slug}`}
                  class="line-clamp-2 text-base font-semibold leading-snug"
                >
                  {item().product.nameMn}
                </a>
                <div class="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <QuantityStepper
                    name={item().product.nameMn}
                    quantity={item().quantity}
                    onChange={(quantity) => cart.setQuantity(item().product.id, quantity)}
                  />
                  <div class="text-right tabular-nums">
                    <b class="text-md">{money(quote().total)}</b>
                    <Show when={quote().saved > 0}>
                      <div class="text-xs text-ink-muted">
                        <s>{money(quote().full)}</s> −{quote().discountPct}%
                      </div>
                    </Show>
                  </div>
                </div>
              </div>
            </li>
          );
        }}
      </For>
    </ul>
  );
}

export function CartTotals(props: {
  totals: {
    readonly subtotal: number;
    readonly discountAmount: number;
    readonly deliveryFee: number;
    readonly grandTotal: number;
  };
  tight?: boolean;
}) {
  return (
    <dl class={["text-base tabular-nums", props.tight ? "space-y-1" : "space-y-2"]}>
      <div class="flex justify-between">
        <dt>Бараа</dt>
        <dd>{money(props.totals.subtotal)}</dd>
      </div>
      <Show when={props.totals.discountAmount > 0}>
        <div class="flex justify-between text-accent">
          <dt>Олноор авсны хөнгөлөлт</dt>
          <dd>−{money(props.totals.discountAmount)}</dd>
        </div>
      </Show>
      <div class="flex justify-between">
        <dt>Хүргэлт</dt>
        <dd>{money(props.totals.deliveryFee)}</dd>
      </div>
      <div class="flex justify-between border-t-2 border-dashed border-line pt-2 text-lg font-black tracking-tight">
        <dt>Нийт</dt>
        <dd>{money(props.totals.grandTotal)}</dd>
      </div>
    </dl>
  );
}
