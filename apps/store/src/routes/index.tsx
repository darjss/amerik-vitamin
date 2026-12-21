import type { StoreProductCard } from "@amerik/contracts";
import { createMemo, Errored, Loading } from "solid-js";

import { ApiClient } from "../api/client";
import { runEffect } from "../api/solid-effect";
import { CatalogView } from "../components/CatalogView";
import { CatalogSkeleton, Problem } from "../components/Problem";
import { SeoHead } from "../components/SeoHead";

const buildItemListJsonLd = (products: ReadonlyArray<StoreProductCard>) =>
  JSON.stringify({
    "@context": "https://schema.org",
    "@type": "ItemList",
    itemListElement: products.slice(0, 24).map((product, index) => ({
      "@type": "ListItem",
      position: index + 1,
      url: `https://amerikvitamin.mn/p/${product.slug}`,
      name: product.nameMn,
    })),
  });

export default function StoreHome() {
  const catalog = createMemo(() => runEffect(ApiClient.use((api) => api.listStoreCatalog())));

  return (
    <Errored fallback={() => <Problem />}>
      <Loading fallback={<CatalogSkeleton />}>
        <SeoHead
          title="Amerik Vitamin — АНУ-аас импортлосон витамин, эрдэс бодис"
          description="АНУ-аас импортлосон витамин, эрдэс бодис, хүнсний нэмэлт. Улаанбаатар хотод өдөр бүр хүргэлттэй."
          jsonLd={buildItemListJsonLd(catalog().products)}
        />
        <CatalogView
          catalog={catalog()}
          heading="Бүх бүтээгдэхүүн"
          subtitle="АНУ-аас импортлосон витамин, эрдэс бодис, өдөр тутмын нэмэлт бүтээгдэхүүн."
        />
      </Loading>
    </Errored>
  );
}
