import { useLocation } from "@solidjs/router";
import { createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";

import { readShelfPhotos } from "../frames/reads";
import { useCart } from "../lib/cart";
import {
  ALL_BRANDS_HREF,
  BRAND_LINKS,
  HELP_LINKS,
  POCKET_ART,
  SHOP_LINKS,
} from "../lib/navigation";
import { FACEBOOK_PAGE_URL } from "../lib/seo";
import { BrandPatch } from "../ui/BrandPatch";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Pocket, PocketPhoto } from "../ui/Pocket";
import { Heading } from "../ui/Text";
import { Art } from "./Art";
import { SearchForm } from "./SearchForm";
import { StoreImage } from "./StoreImage";

const ALL_HREF = "/c/all";

const HELP_LINK =
  "flex min-h-11 items-center border-b-2 border-dashed border-line text-base font-semibold";

function PocketFill(props: { href: string; photo: string | undefined }) {
  const [loaded, setLoaded] = createSignal(false);

  return (
    <Show
      when={POCKET_ART.get(props.href)}
      fallback={
        <Show when={props.photo}>
          {(photo) => (
            <PocketPhoto loaded={loaded()}>
              <StoreImage
                src={photo()}
                alt=""
                width={180}
                breakpoints={[180]}
                eager
                onLoad={() => setLoaded(true)}
              />
            </PocketPhoto>
          )}
        </Show>
      }
    >
      {(kind) => <Art name={kind().art} width={kind().width} height={kind().height} eager />}
    </Show>
  );
}

export function Menu(props: { search: boolean; close: () => void }) {
  const cart = useCart();
  const location = useLocation();
  const photos = createMemo(() => readShelfPhotos());
  const photoOf = (href: string) => photos().find((photo) => photo.href === href)?.image;

  return (
    <Dialog side="left" title="Цэс" onClose={() => props.close()}>
      {(close) => (
        <div
          class="flex min-h-0 flex-1 flex-col"
          onClick={(event) =>
            event.target instanceof Element && event.target.closest("a") ? close() : undefined
          }
        >
          <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-1 pb-6">
            <Show when={props.search}>
              <SearchForm field="menu-search" autofocus />
            </Show>
            <nav class="mt-5 grid grid-cols-3 gap-x-2 gap-y-3" aria-label="Бараа">
              <For each={SHOP_LINKS} keyed={false}>
                {(link, index) => (
                  <Pocket
                    href={link().href}
                    label={link().label}
                    index={index}
                    current={location.pathname === link().href}
                    wide={link().href === ALL_HREF}
                  >
                    <Errored fallback={() => null}>
                      <Loading fallback={null}>
                        <PocketFill href={link().href} photo={photoOf(link().href)} />
                      </Loading>
                    </Errored>
                  </Pocket>
                )}
              </For>
            </nav>
            <nav class="mt-6" aria-label="Брэнд">
              <Heading size="label">Брэнд</Heading>
              <div class="mt-2 grid grid-cols-2 gap-2">
                <For each={BRAND_LINKS} keyed={false}>
                  {(link, index) => (
                    <BrandPatch
                      href={link().href}
                      name={link().label}
                      index={index}
                      current={location.pathname === link().href}
                      plain={link().href === ALL_BRANDS_HREF}
                    />
                  )}
                </For>
              </div>
            </nav>
            <nav class="mt-7" aria-label="Тусламж">
              <Heading size="label">Тусламж</Heading>
              <div class="grid grid-cols-2 gap-x-4">
                <For each={HELP_LINKS} keyed={false}>
                  {(link) => (
                    <a class={HELP_LINK} href={link().href}>
                      {link().label}
                    </a>
                  )}
                </For>
                <a
                  class={HELP_LINK}
                  href={FACEBOOK_PAGE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Facebook-ээр бичих
                </a>
              </div>
            </nav>
          </div>
          <div class="flex items-center gap-2 bg-canvas px-4 pt-2.5 pb-safe shadow-bar">
            <Button
              class="flex-1"
              onClick={() => {
                close();
                cart.setHelpOpen(true);
              }}
            >
              <Art name="s1" width={230} height={231} eager class="-my-4 size-14" />
              Сонгоход тусална уу
            </Button>
            <Button
              tone="butter"
              aria-label={`Хадгалсан бараа, ${cart.saved().length}`}
              onClick={() => {
                close();
                cart.setListOpen(true);
              }}
            >
              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
                fill="currentColor"
                class="w-6 text-thread"
              >
                <path d="M12 21C9 18 2 14 2 8a5.2 5.2 0 0 1 10-2 5.2 5.2 0 0 1 10 2c0 6-7 10-10 13Z" />
              </svg>
              {cart.saved().length}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
