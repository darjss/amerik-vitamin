import { getRequestEvent, isServer, useHead } from "@solidjs/web";

import {
  PRIVATE_SHARE_TEXT,
  SITE_NAME,
  SITE_ORIGIN,
  STORE_SHARE_IMAGE,
  withoutSiteName,
} from "../lib/seo";

const pageOrigin = () => {
  const requestUrl = isServer ? getRequestEvent()?.request.url : globalThis.location.href;

  return requestUrl === undefined ? SITE_ORIGIN : new URL(requestUrl).origin;
};

const named = (name: string, content: string) => ({
  tag: "meta" as const,
  props: { name, content },
});

const shared = (property: string, content: string) => ({
  tag: "meta" as const,
  props: { property, content },
});

export type SeoHeadProps = {
  title: string;
  description: string;
  jsonLd?: string;
  canonical?: string;
  image?: string;
  imageAlt?: string;
  product?: { brand: string; price: number; inStock: boolean };
  noindex?: boolean;
};

export function SeoHead(props: SeoHeadProps) {
  const origin = pageOrigin();

  useHead(() => {
    const { canonical, product, jsonLd } = props;
    const url = canonical ? `${SITE_ORIGIN}${canonical}` : undefined;
    const description = url ? props.description : PRIVATE_SHARE_TEXT;

    return [
      { tag: "title" as const, props: { children: props.title } },
      named("description", description),
      url
        ? [
            { tag: "link" as const, key: "canonical", props: { rel: "canonical", href: url } },
            shared("og:url", url),
          ]
        : [],
      props.noindex || !url ? named("robots", "noindex, nofollow") : [],
      shared("og:type", product ? "product" : "website"),
      shared("og:site_name", SITE_NAME),
      shared("og:locale", "mn_MN"),
      shared("og:title", url ? withoutSiteName(props.title) : SITE_NAME),
      shared("og:description", description),
      shared("og:image", new URL(props.image ?? STORE_SHARE_IMAGE, origin).href),
      shared("og:image:type", "image/jpeg"),
      shared("og:image:width", "1200"),
      shared("og:image:height", "630"),
      shared("og:image:alt", props.imageAlt ?? SITE_NAME),
      named("twitter:card", "summary_large_image"),
      product
        ? [
            shared("product:brand", product.brand),
            shared("product:price:amount", String(product.price)),
            shared("product:price:currency", "MNT"),
            shared("product:availability", product.inStock ? "in stock" : "out of stock"),
            shared("product:condition", "new"),
          ]
        : [],
      jsonLd
        ? {
            tag: "script" as const,
            key: "structured-data",
            props: { type: "application/ld+json", children: jsonLd },
          }
        : [],
    ].flat();
  });

  return null;
}
