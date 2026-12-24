import { money } from "@amerik/sdk/format";
import { createSignal, For, onSettled, Show } from "solid-js";

import { followNewestUnpaidOrder, newestUnpaidOrder } from "../lib/unpaid-orders";
import { ButtonLink } from "../ui/Button";
import { PhotoPatch } from "../ui/Photo";
import { Heading } from "../ui/Text";
import { StoreImage } from "./StoreImage";

const PHOTOS = 2;

export function UnpaidPatch() {
  const [newest, setNewest] = createSignal(newestUnpaidOrder());

  onSettled(() => followNewestUnpaidOrder((order) => setNewest(order)));

  return (
    <Show when={newest()}>
      {(order) => (
        <section
          aria-label="Төлөөгүй захиалга"
          class="weave stitched absolute inset-x-4 top-3 z-3 mx-auto max-w-md animate-drop-in rounded-cloth bg-butter-soft p-3.5 shadow-lift outline-accent"
        >
          <div class="flex items-center gap-3">
            <Show when={order().photos.length > 0}>
              <span class="flex flex-none -space-x-3">
                <For each={order().photos.slice(0, PHOTOS)} keyed={false}>
                  {(photo) => (
                    <PhotoPatch frame="thumb" class="size-16 odd:-rotate-3 even:rotate-3">
                      <StoreImage src={photo()} alt="" width={120} eager />
                    </PhotoPatch>
                  )}
                </For>
              </span>
            </Show>
            <div class="min-w-0 flex-1">
              <Heading size="section">Төлөөгүй захиалга</Heading>
              <Show when={order().due}>
                {(due) => (
                  <b class="text-xl font-black tracking-tight tabular-nums">{money(due())}</b>
                )}
              </Show>
            </div>
          </div>
          <ButtonLink class="mt-2 w-full" href={`/pay/${order().code}`}>
            Төлбөрөө төлөх
          </ButtonLink>
        </section>
      )}
    </Show>
  );
}
