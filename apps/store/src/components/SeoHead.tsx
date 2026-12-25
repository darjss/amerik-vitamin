import { IMAGE_HOST } from "@amerik/sdk/format";
import { getRequestEvent, isServer } from "@solidjs/web";
import { For, Show } from "solid-js";

import {
  HERO_ART,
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

export function SeoHead(props: {
  title: string;
  description: string;
  jsonLd?: string;
  canonical?: string;
  image?: string;
  imageAlt?: string;
  product?: { brand: string; price: number; inStock: boolean };
  noindex?: boolean;
  preloadHero?: boolean;
  preloadImage?: {
    readonly src: string;
    readonly srcset?: string;
    readonly sizes?: string;
  };
}) {
  const canonicalUrl = () => (props.canonical ? `${SITE_ORIGIN}${props.canonical}` : undefined);
  const shareTitle = () => (props.canonical ? withoutSiteName(props.title) : SITE_NAME);
  const description = () => (props.canonical ? props.description : PRIVATE_SHARE_TEXT);
  const image = () => new URL(props.image ?? STORE_SHARE_IMAGE, pageOrigin()).href;

  return (
    <>
      <title>{props.title}</title>
      <link rel="preconnect" href={`https://${IMAGE_HOST}`} crossorigin="" />
      <link
        rel="preload"
        as="font"
        type="font/woff2"
        href="/fonts/onest-mn-tugrik.woff2"
        crossorigin=""
      />
      <Show when={props.preloadHero}>
        <For each={HERO_ART} keyed={false}>
          {(art) => (
            <link
              rel="preload"
              as="image"
              type="image/avif"
              href={art().href}
              media={art().media}
              fetchpriority="high"
            />
          )}
        </For>
      </Show>
      <Show when={props.preloadImage}>
        {(preload) => (
          <link
            rel="preload"
            as="image"
            href={preload().srcset ? undefined : preload().src}
            imagesrcset={preload().srcset}
            imagesizes={preload().sizes}
            fetchpriority="high"
          />
        )}
      </Show>
      <meta name="description" content={description()} />
      <Show when={canonicalUrl()}>{(url) => <link rel="canonical" href={url()} />}</Show>
      <Show when={props.noindex || !props.canonical}>
        <meta name="robots" content="noindex, nofollow" />
      </Show>
      <meta property="og:type" content={props.product ? "product" : "website"} />
      <meta property="og:site_name" content={SITE_NAME} />
      <meta property="og:locale" content="mn_MN" />
      <meta property="og:title" content={shareTitle()} />
      <meta property="og:description" content={description()} />
      <Show when={canonicalUrl()}>{(url) => <meta property="og:url" content={url()} />}</Show>
      <meta property="og:image" content={image()} />
      <meta property="og:image:type" content="image/jpeg" />
      <meta property="og:image:width" content="1200" />
      <meta property="og:image:height" content="630" />
      <meta property="og:image:alt" content={props.imageAlt ?? SITE_NAME} />
      <meta name="twitter:card" content="summary_large_image" />
      <Show when={props.product}>
        {(product) => (
          <>
            <meta property="product:brand" content={product().brand} />
            <meta property="product:price:amount" content={String(product().price)} />
            <meta property="product:price:currency" content="MNT" />
            <meta
              property="product:availability"
              content={product().inStock ? "in stock" : "out of stock"}
            />
            <meta property="product:condition" content="new" />
          </>
        )}
      </Show>
      <Show when={props.jsonLd}>
        {(script) => <script type="application/ld+json">{script()}</script>}
      </Show>
    </>
  );
}
