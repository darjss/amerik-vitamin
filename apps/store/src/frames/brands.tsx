import type { StoreCatalog } from "@amerik/contracts";
import type { JSX } from "@solidjs/web";
import type { Slot } from "@solidjs/web/frames/server";
import { For } from "solid-js";

import { Footer } from "../components/Footer";
import type { SeoHeadProps } from "../components/SeoHead";
import { ALL_BRANDS_HREF } from "../lib/navigation";
import { brandsText, breadcrumbNode, structuredData } from "../lib/page-seo";
import { SITE_NAME } from "../lib/seo";
import { BrandPatch } from "../ui/BrandPatch";
import { Crumbs } from "../ui/Crumbs";
import { Heading } from "../ui/Text";

const TITLE = "Бүх брэнд";

export function BrandsPage(props: {
  catalog: StoreCatalog;
  head: Slot<SeoHeadProps>;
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
      <props.head
        title={`Витамины брэндүүд: ${brandsText(props.catalog.products)} | ${SITE_NAME}`}
        description={`АНУ-ын ${brands().length} витамин, нэмэлт тэжээлийн брэнд нэг дор: ${brandsText(props.catalog.products)}. Брэнд бүрийн барааг Монголд хүргэнэ.`}
        canonical={ALL_BRANDS_HREF}
        jsonLd={structuredData([
          breadcrumbNode([
            { href: "/", label: "Нүүр" },
            { href: ALL_BRANDS_HREF, label: TITLE },
          ]),
        ])}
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
      <Footer config={props.catalog.storeConfig} />
      {props.cartDrawer}
    </div>
  );
}
