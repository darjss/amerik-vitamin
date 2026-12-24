import type { StoreCatalog } from "@amerik/contracts";
import type { JSX } from "@solidjs/web";
import { For } from "solid-js";

import { Art } from "../components/Art";
import { SearchForm } from "../components/SearchForm";
import { SeoHead } from "../components/SeoHead";
import { POPULAR_SLUGS } from "../lib/collections";
import { SHOP_LINKS } from "../lib/navigation";
import { ButtonLink } from "../ui/Button";
import { ChipLink } from "../ui/Form";
import { Heading } from "../ui/Text";
import { StaticFooter, StaticProductCard } from "./frame-helpers";

const FOUR = "M72 22L24 118H122M92 74V176";

const FOUR_SEWN = "M72 22L24 118H74";

function Four(props: { sewn: string }) {
  return (
    <svg viewBox="0 0 146 196" fill="none" class="satin w-full" aria-hidden="true">
      <path d={FOUR} />
      <path d={props.sewn} />
      <path d={props.sewn} />
      <path d={props.sewn} />
    </svg>
  );
}

function StitchedNumber() {
  return (
    <div
      role="img"
      aria-label="404"
      class="mx-auto grid w-full max-w-105 grid-cols-[1fr_1.25fr_1fr] items-center gap-1"
    >
      <Four sewn={FOUR} />
      <div class="relative">
        <Art name="hoop" width={420} height={473} eager class="h-auto w-full" />
        <Art
          name="s4"
          width={230}
          height={220}
          eager
          class="absolute inset-x-0 top-[30%] mx-auto h-auto w-[62%] animate-nod"
        />
      </div>
      <div class="relative">
        <Four sewn={FOUR_SEWN} />
        <i class="satin-needle animate-bob" />
      </div>
    </div>
  );
}

export function NotFoundPage(props: {
  title: string;
  catalog: StoreCatalog;
  header: JSX.Element;
  save: (slug: string) => JSX.Element;
  cartDrawer: JSX.Element;
}) {
  const popular = () =>
    POPULAR_SLUGS.flatMap(
      (slug) =>
        props.catalog.products.find((product) => product.slug === slug && product.stock !== 0) ??
        [],
    ).slice(0, 4);

  return (
    <div class="flex min-h-dvh flex-col">
      <SeoHead title={`${props.title} | Amerik Vitamin`} description="Хуудас олдсонгүй." noindex />
      {props.header}
      <main class="mx-auto w-full max-w-shell flex-1 overflow-x-clip px-4 pt-8 pb-6">
        <StitchedNumber />
        <div class="mx-auto mt-5 max-w-lg text-center">
          <Heading as="h1">{props.title}</Heading>
          <p class="mt-2 mb-5 text-md text-ink-muted">
            Хаяг нь буруу эсвэл хуудас нь байхгүй болсон байна. Хайгаад үзээрэй.
          </p>
          <SearchForm field="missing-search" />
        </div>
        <nav
          class="mx-auto mt-6 flex max-w-2xl flex-wrap justify-center gap-2"
          aria-label="Ангилал"
        >
          <For each={SHOP_LINKS} keyed={false}>
            {(link) => (
              <ChipLink href={link().href} current={false}>
                {link().label}
              </ChipLink>
            )}
          </For>
        </nav>
        <section class="mt-12">
          <Heading>Их авдаг бараа</Heading>
          <div class="mt-5 grid grid-cols-2 gap-x-3.5 gap-y-6.5 md:grid-cols-4 md:gap-x-6 md:gap-y-8.5">
            <For each={popular()} keyed={(product) => product.id}>
              {(product) => (
                <StaticProductCard product={product()} save={props.save(product().slug)} />
              )}
            </For>
          </div>
          <ButtonLink fit href="/">
            Нүүр хуудас
          </ButtonLink>
        </section>
      </main>
      <StaticFooter config={props.catalog.storeConfig} />
      {props.cartDrawer}
    </div>
  );
}
