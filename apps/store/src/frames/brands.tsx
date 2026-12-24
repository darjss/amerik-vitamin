import type { StoreCatalog } from "@amerik/contracts";
import type { JSX } from "@solidjs/web";
import { For } from "solid-js";

import { SeoHead } from "../components/SeoHead";
import { ALL_BRANDS_HREF } from "../lib/navigation";
import { BrandPatch } from "../ui/BrandPatch";
import { Crumbs } from "../ui/Crumbs";
import { Heading } from "../ui/Text";
import { StaticFooter } from "./frame-helpers";

const TITLE = "Бүх брэнд";

export function BrandsPage(props: {
  catalog: StoreCatalog;
  header: JSX.Element;
  cartDrawer: JSX.Element;
}) {
  const brands = () =>
    props.catalog.brands
      .map((brand) => ({
        slug: brand.slug,
        name: brand.name,
        count: props.catalog.products.filter((product) => product.brandSlug === brand.slug).length,
      }))
      .filter((brand) => brand.count > 0)
      .toSorted((a, b) => b.count - a.count);

  return (
    <div class="flex min-h-dvh flex-col">
      <SeoHead
        title={`${TITLE} — Amerik Vitamin`}
        description="АНУ-аас импортлосон витамин, эрдэс бодисын брэндүүд."
        canonical={ALL_BRANDS_HREF}
      />
      {props.header}
      <main class="mx-auto w-full max-w-shell flex-1 px-4 pt-5">
        <Crumbs links={[{ href: "/", label: "Нүүр" }]} current={TITLE} />
        <Heading as="h1" size="display" class="mt-2">
          {TITLE}
        </Heading>
        <nav class="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Брэнд">
          <For each={brands()} keyed={(brand) => brand.slug}>
            {(brand, index) => (
              <BrandPatch
                href={`/b/${brand().slug}`}
                name={brand().name}
                index={index()}
                note={`${brand().count} бараа`}
              />
            )}
          </For>
        </nav>
      </main>
      <StaticFooter config={props.catalog.storeConfig} />
      {props.cartDrawer}
    </div>
  );
}
