import type { StoreProductCard } from "@amerik/contracts";
import { useParams } from "@solidjs/router";
import { createMemo, Errored, Loading } from "solid-js";

import { ApiClient } from "../../api/client";
import { runEffect } from "../../api/solid-effect";
import { CatalogView } from "../../components/CatalogView";
import { CatalogSkeleton, Problem } from "../../components/Problem";
import { SeoHead } from "../../components/SeoHead";

const buildBrandJsonLd = (name: string, products: ReadonlyArray<StoreProductCard>) =>
  JSON.stringify({
    "@context": "https://schema.org",
    "@type": "ItemList",
    name,
    itemListElement: products.slice(0, 24).map((product, index) => ({
      "@type": "ListItem",
      position: index + 1,
      url: `https://amerikvitamin.mn/p/${product.slug}`,
      name: product.nameMn,
    })),
  });

export default function BrandPage() {
  const params = useParams();
  const catalog = createMemo(() => runEffect(ApiClient.use((api) => api.listStoreCatalog())));

  const brand = () => catalog().brands.find((item) => item.slug === params.slug);
  const heading = () => brand()?.name ?? params.slug ?? "Брэнд";

  const brandProducts = () =>
    catalog().products.filter((product) => product.brandSlug === params.slug);

  return (
    <Errored fallback={() => <Problem />}>
      <Loading fallback={<CatalogSkeleton />}>
        <SeoHead
          title={`${heading()} — Amerik Vitamin`}
          description={`${heading()} брэндийн бүтээгдэхүүнүүд. АНУ-аас импортлосон витамин, эрдэс бодис.`}
          jsonLd={buildBrandJsonLd(heading(), brandProducts())}
        />
        <CatalogView
          catalog={catalog()}
          heading={heading()}
          subtitle={`${brandProducts().length} бүтээгдэхүүн`}
          activeBrandSlug={params.slug}
        />
      </Loading>
    </Errored>
  );
}
