import { IMAGE_HOST } from "@amerik/sdk/format";
import { Show } from "solid-js";

import { absoluteUrl, DEFAULT_OG_IMAGE, SITE_NAME } from "../lib/seo";

export function SeoHead(props: {
  title: string;
  description: string;
  jsonLd?: string;
  canonical?: string;
  ogType?: "website" | "product" | "article";
  image?: string;
  imageAlt?: string;
  noindex?: boolean;
  preloadImage?: string;
}) {
  const canonicalUrl = () => (props.canonical ? absoluteUrl(props.canonical) : undefined);

  const imageUrl = () => (props.image ? absoluteUrl(props.image) : DEFAULT_OG_IMAGE);

  return (
    <>
      <title>{props.title}</title>
      <link rel="icon" type="image/png" href="/logo.png" />
      <link rel="preconnect" href={`https://${IMAGE_HOST}`} crossorigin="" />
      <link
        rel="preload"
        as="font"
        type="font/woff2"
        href="/fonts/onest-mn-tugrik.woff2"
        crossorigin=""
      />
      <Show when={props.preloadImage}>
        {(href) => (
          <link rel="preload" as="image" type="image/avif" href={href()} fetchpriority="high" />
        )}
      </Show>
      <meta name="description" content={props.description} />
      <Show when={canonicalUrl()}>{(url) => <link rel="canonical" href={url()} />}</Show>
      <Show when={props.noindex}>
        <meta name="robots" content="noindex, nofollow" />
      </Show>
      <meta property="og:type" content={props.ogType ?? "website"} />
      <meta property="og:site_name" content={SITE_NAME} />
      <meta property="og:locale" content="mn_MN" />
      <meta property="og:title" content={props.title} />
      <meta property="og:description" content={props.description} />
      <Show when={canonicalUrl()}>{(url) => <meta property="og:url" content={url()} />}</Show>
      <meta property="og:image" content={imageUrl()} />
      <Show when={props.imageAlt}>{(alt) => <meta property="og:image:alt" content={alt()} />}</Show>
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={props.title} />
      <meta name="twitter:description" content={props.description} />
      <meta name="twitter:image" content={imageUrl()} />
      <Show when={props.jsonLd}>
        {(script) => <script type="application/ld+json">{script()}</script>}
      </Show>
    </>
  );
}
