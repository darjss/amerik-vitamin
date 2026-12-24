import { useLocation } from "@solidjs/router";
import { createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";

import { readMenuShelves } from "../frames/reads";
import { useCart } from "../lib/cart";
import type { PocketArt } from "../lib/navigation";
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

function PocketFill(props: { art: PocketArt | undefined; photo: string | undefined }) {
  const [loaded, setLoaded] = createSignal(false);

  return (
    <Show
      when={props.art}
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
      {(art) => <Art name={art().name} width={art().width} height={art().height} eager />}
    </Show>
  );
}

export function Menu(props: { search: boolean; close: () => void }) {
  const cart = useCart();
  const location = useLocation();
  const shelves = createMemo(() => readMenuShelves());
  const photoOf = (href: string) => shelves().photos.find((photo) => photo.href === href)?.image;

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
            <Errored fallback={() => null}>
              <nav class="mt-5" aria-label="Юунд хэрэгтэй вэ?">
                <Heading size="label">Юунд хэрэгтэй вэ?</Heading>
                <div class="mt-2 min-h-111">
                  <Loading fallback={null}>
                    <div class="grid grid-cols-3 gap-x-2 gap-y-3">
                      <For each={shelves().goals} keyed={false}>
                        {(goal, index) => (
                          <Pocket
                            href={goal().href}
                            label={goal().label}
                            index={index}
                            current={location.pathname === goal().href}
                          >
                            <PocketFill art={goal().art} photo={goal().image} />
                          </Pocket>
                        )}
                      </For>
                    </div>
                  </Loading>
                </div>
              </nav>
            </Errored>
            <Heading size="label" class="mt-6">
              Төрлөөр нь
            </Heading>
            <nav class="mt-2 grid grid-cols-3 gap-x-2 gap-y-3" aria-label="Төрлөөр нь">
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
                        <PocketFill
                          art={POCKET_ART.get(link().href)}
                          photo={photoOf(link().href)}
                        />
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
          <div class="bg-canvas px-4 pt-2.5 pb-safe shadow-bar">
            <Button
              class="w-full"
              onClick={() => {
                close();
                cart.setHelpOpen(true);
              }}
            >
              <Art name="s1" width={230} height={231} eager class="-my-4 size-14" />
              Сонгоход тусална уу
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
