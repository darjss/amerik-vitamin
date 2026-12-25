import routes from "virtual:file-routes";
import { homeCss, inlineCss } from "virtual:amerik-inline-css";
import { IMAGE_HOST } from "@amerik/sdk/format";
import type { RequestEvent } from "@solidjs/web";
import { createAPIHandler } from "filesystem-routing/api";

import {
  FRAME_CACHE_CONTROL,
  HERO_ART,
  PUBLIC_INFO_PATHS,
  REDIRECT_CACHE_CONTROL,
  SITE_ORIGIN,
} from "./lib/seo";

const api = createAPIHandler(routes);

const PRIVATE_PREFIXES = [
  "/_internal/",
  "/checkout",
  "/pay/",
  "/order/",
  "/_server",
  "/rpc",
] as const;

const EARLY_HINTS_LINKS = [
  `<https://${IMAGE_HOST}>; rel=preconnect; crossorigin`,
  `</fonts/onest-mn-tugrik.woff2>; rel=preload; as=font; type="font/woff2"; crossorigin`,
] as const;

const HOME_HERO_LINKS = HERO_ART.map(
  (art) =>
    `<${art.href}>; rel=preload; as=image; type="image/avif"; media="${art.media}"; fetchpriority=high`,
);

const SITE_HOST = new URL(SITE_ORIGIN).hostname;

const SHELF_SEARCH_RE = /^\?(?:sort=(?:day|price)(?:&page=[1-9]\d{0,2})?|page=[1-9]\d{0,2})$/u;

const escapeRegExp = (value: string) => value.replaceAll(/[.*+?^${}()|[\]\\]/gu, "\\$&");

const stylesheetTagPattern = (href: string) =>
  href.length > 0
    ? new RegExp(
        `<link\\b(?=[^>]*\\brel=["']stylesheet["'])(?=[^>]*\\bhref=["']${escapeRegExp(href)}["'])[^>]*>`,
        "iu",
      )
    : null;

const safeInlineCss = (css: string) => css.replaceAll(/<\/style/giu, "<\\/style");

const INLINE_STYLESHEET_RE = stylesheetTagPattern(inlineCss.href);

const SAFE_INLINE_CSS = safeInlineCss(inlineCss.css);

const HOME_STYLESHEET_RE = stylesheetTagPattern(homeCss.href);

const SAFE_HOME_CSS = safeInlineCss(homeCss.css);

const replaceStylesheet = (html: string, pattern: RegExp | null, attr: string, css: string) =>
  pattern && css.length > 0 && pattern.test(html)
    ? html.replace(pattern, () => `<style ${attr}="">${css}</style>`)
    : html;

const isPrivatePath = (pathname: string) =>
  PRIVATE_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(prefix)) ||
  pathname === "/pay" ||
  pathname === "/order";

const isPublicInfoPath = (pathname: string) => PUBLIC_INFO_PATHS.includes(pathname);

const isCatalogPath = (pathname: string) =>
  pathname === "/" ||
  pathname.startsWith("/c/") ||
  pathname.startsWith("/b/") ||
  pathname.startsWith("/p/") ||
  isPublicInfoPath(pathname);

const isCacheableSearch = (url: URL) =>
  url.search.length === 0 ||
  ((url.pathname.startsWith("/c/") || url.pathname.startsWith("/b/")) &&
    SHELF_SEARCH_RE.test(url.search));

const cacheTagFor = (pathname: string) => {
  const productMatch = /^\/p\/([^/]+)$/u.exec(pathname);

  return productMatch ? `catalog,product:${productMatch[1]}` : "catalog";
};

const isHtmlResponse = (response: Response) =>
  (response.headers.get("content-type") ?? "").toLowerCase().includes("text/html");

const letHeroLoadFirst = (html: string) =>
  html
    .replaceAll(
      /<link rel="modulepreload" href="([^"]+)">/gu,
      '<link rel="modulepreload" href="$1" fetchpriority="low">',
    )
    .replace(
      /<script type="module" src="(\/assets\/[^"]+)" async>/u,
      '<script type="module" src="$1" fetchpriority="low" async>',
    );

const inlineStylesheet = async (response: Response, headers: Headers, pathname: string) => {
  const source = await response.text();
  const html = pathname === "/" ? letHeroLoadFirst(source) : source;

  const withEntryCss = replaceStylesheet(
    html,
    INLINE_STYLESHEET_RE,
    "data-amerik-inline-css",
    SAFE_INLINE_CSS,
  );

  const nextHtml = replaceStylesheet(
    withEntryCss,
    HOME_STYLESHEET_RE,
    "data-amerik-home-css",
    SAFE_HOME_CSS,
  );

  headers.delete("content-length");

  return nextHtml;
};

const applyHeaders = async (request: Request, response: Response, durationMs: number) => {
  const url = new URL(request.url);
  const headers = new Headers(response.headers);
  const existingTiming = headers.get("Server-Timing");
  const ssrTiming = `store-ssr;dur=${durationMs.toFixed(1)}`;

  headers.set("Server-Timing", existingTiming ? `${existingTiming}, ${ssrTiming}` : ssrTiming);

  const frameLoaded = headers.get("Cache-Control") === FRAME_CACHE_CONTROL;

  const isPublicFrame =
    url.pathname.startsWith("/_server") &&
    request.method === "GET" &&
    response.status === 200 &&
    frameLoaded;

  const shouldNoStore = !isPublicFrame && isPrivatePath(url.pathname);

  const shouldCacheRedirect =
    !shouldNoStore &&
    request.method === "GET" &&
    response.status === 301 &&
    !headers.has("Cache-Control");

  const isCatalogHtml =
    !shouldNoStore &&
    request.method === "GET" &&
    response.status === 200 &&
    isCatalogPath(url.pathname) &&
    isHtmlResponse(response);

  const shouldEdgeCache =
    isCatalogHtml && isCacheableSearch(url) && (frameLoaded || isPublicInfoPath(url.pathname));

  const _hiddenFromSearch =
    url.hostname === SITE_HOST ? undefined : headers.set("X-Robots-Tag", "noindex");

  const _hintsApplied = isCatalogHtml
    ? EARLY_HINTS_LINKS.forEach((link) => headers.append("Link", link))
    : undefined;

  const _heroHinted =
    isCatalogHtml && url.pathname === "/"
      ? HOME_HERO_LINKS.forEach((link) => headers.append("Link", link))
      : undefined;

  const _compressible = headers.has("X-Frame-Stream")
    ? headers.set("Content-Type", "text/x-component")
    : undefined;

  const _cacheApplied = shouldNoStore
    ? (headers.set("Cache-Control", "private, no-store"), headers.delete("Cache-Tag"))
    : isPublicFrame
      ? undefined
      : shouldCacheRedirect
        ? headers.set("Cache-Control", REDIRECT_CACHE_CONTROL)
        : shouldEdgeCache
          ? (headers.set(
              "Cache-Control",
              "public, max-age=30, s-maxage=604800, stale-while-revalidate=2592000",
            ),
            headers.set("Cache-Tag", cacheTagFor(url.pathname)))
          : isCatalogHtml || response.status === 404
            ? headers.set("Cache-Control", "private, no-cache")
            : undefined;

  const hasInlineCss =
    (INLINE_STYLESHEET_RE !== null && inlineCss.css.length > 0) ||
    (HOME_STYLESHEET_RE !== null && homeCss.css.length > 0);

  const body =
    hasInlineCss && isHtmlResponse(response)
      ? await inlineStylesheet(response, headers, url.pathname)
      : response.body;

  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};

export default [
  async (event: RequestEvent, next: () => Promise<Response>) => {
    const start = performance.now();
    const response = await api(event.request, next);
    const durationMs = performance.now() - start;

    return applyHeaders(event.request, response, durationMs);
  },
];
