import type { StoreConfigView } from "@amerik/contracts";
import { money } from "@amerik/sdk/format";
import { createMemo, For, Show } from "solid-js";

import { useCart } from "../lib/cart";
import { newestUnpaidOrder } from "../lib/unpaid-orders";
import { ButtonLink } from "../ui/Button";
import { PhotoPatch } from "../ui/Photo";
import { Heading } from "../ui/Text";
import { StoreImage } from "./StoreImage";

const PHOTOS = 2;

export function WelcomePatch(props: { config: StoreConfigView }) {
  const cart = useCart();

  const welcome = createMemo(() => {
    const { items } = cart.state;
    const unpaid = newestUnpaidOrder();
    const ordered = new Set(unpaid?.lines.map((line) => line.productId));

    return unpaid
      ? {
          title: "Төлөөгүй захиалга",
          total: unpaid.due,
          items: items.filter((item) => ordered.has(item.product.id)),
          href: `/pay/${unpaid.code}`,
          action: "Төлбөрөө төлөх",
          track: () => undefined,
        }
      : {
          title: "Сагс тань хэвээр",
          total: cart.totals(props.config).discountedSubtotal,
          items: [...items],
          href: "/checkout",
          action: "Захиалгаа үргэлжлүүлэх",
          track: () => cart.trackCheckout(props.config),
        };
  });

  return (
    <section
      aria-label={welcome().title}
      class="weave stitched absolute inset-x-4 top-3 z-3 mx-auto max-w-md animate-drop-in rounded-cloth bg-butter-soft p-3.5 shadow-lift outline-accent"
    >
      <div class="flex items-center gap-3">
        <span class="flex flex-none -space-x-3">
          <For each={welcome().items.slice(0, PHOTOS)} keyed={(item) => item.product.id}>
            {(item) => (
              <PhotoPatch frame="thumb" class="size-16 odd:-rotate-3 even:rotate-3">
                <StoreImage src={item().product.image ?? undefined} alt="" width={120} eager />
              </PhotoPatch>
            )}
          </For>
        </span>
        <div class="min-w-0 flex-1">
          <Heading size="section">{welcome().title}</Heading>
          <Show when={welcome().total}>
            {(total) => (
              <b class="text-xl font-black tracking-tight tabular-nums">{money(total())}</b>
            )}
          </Show>
        </div>
      </div>
      <ButtonLink class="mt-2 w-full" href={welcome().href} onClick={() => welcome().track()}>
        {welcome().action}
      </ButtonLink>
    </section>
  );
}
