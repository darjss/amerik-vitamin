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

const TRACKING_PARAMS = new Set([
  "fbclid",
  "gclid",
  "ttclid",
  "msclkid",
  "igsh",
  "igshid",
  "mc_cid",
  "mc_eid",
  "s_kwcid",
]);

const TRACKING_CACHE_CONTROL = "public, max-age=120, s-maxage=120, stale-while-revalidate=300";

const isTrackingParam = (name: string) => {
  const lower = name.toLowerCase();

  return lower.startsWith("utm_") || TRACKING_PARAMS.has(lower);
};

const stripTrackingParams = (url: URL) => {
  const stripped = new URL(url.toString());
  const trackingKeys = [...new Set([...stripped.searchParams.keys()].filter(isTrackingParam))];

  trackingKeys.forEach((key) => stripped.searchParams.delete(key));

  return stripped;
};

type WorkersCacheStorage = CacheStorage & { readonly default?: Cache };

const readDefaultCache = (storage: WorkersCacheStorage) => storage.default ?? null;

const getDefaultCache = (): Cache | null => {
  try {
    return "caches" in globalThis ? readDefaultCache(caches) : null;
  } catch {
    return null;
  }
};

const loadWaitUntil = async () => {
  try {
    const workers = await import("cloudflare:workers");

    return workers.waitUntil;
  } catch (error) {
    console.debug("cloudflare:workers unavailable", error);

    return null;
  }
};

const scheduleBackground = async (task: Promise<unknown>) => {
  const safeTask = task.catch((error) => {
    console.debug("store tracking cache write failed", error);
  });

  const waitUntil = await loadWaitUntil();

  return waitUntil ? waitUntil(safeTask) : safeTask;
};

const appendServerTiming = (headers: Headers, entry: string) => {
  const existing = headers.get("Server-Timing");

  headers.set("Server-Timing", existing ? `${existing}, ${entry}` : entry);
};

const buildTrackingHitResponse = (cached: Response, lookupMs: number) => {
  const headers = new Headers(cached.headers);
  headers.set("Cache-Control", "private, no-cache");
  headers.delete("Cache-Tag");
  headers.delete("Set-Cookie");
  headers.set("Server-Timing", `store-cache;desc=tracking-hit;dur=${lookupMs.toFixed(1)}`);

  return new Response(cached.body, {
    status: cached.status,
    statusText: cached.statusText,
    headers,
  });
};

const buildCacheableTrackingResponse = (response: Response, pathname: string) => {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", TRACKING_CACHE_CONTROL);
  headers.set("Cache-Tag", cacheTagFor(pathname));
  headers.delete("Set-Cookie");
  headers.delete("Server-Timing");

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};

type TrackingCacheContext = {
  readonly cache: Cache;
  readonly canonicalRequest: Request;
  readonly canonicalUrl: URL;
  readonly lookupMs: number;
};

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

const applyHeaders = async (
  request: Request,
  response: Response,
  durationMs: number,
  tracking?: TrackingCacheContext,
) => {
  const url = new URL(request.url);
  const headers = new Headers(response.headers);

  appendServerTiming(headers, `store-ssr;dur=${durationMs.toFixed(1)}`);

  const _missTiming = tracking
    ? appendServerTiming(
        headers,
        `store-cache;desc=tracking-miss;dur=${tracking.lookupMs.toFixed(1)}`,
      )
    : undefined;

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

  const isCacheableContent = frameLoaded || isPublicInfoPath(url.pathname);

  const shouldEdgeCache = isCatalogHtml && isCacheableSearch(url) && isCacheableContent;

  const shouldStoreTrackingCanonical =
    tracking !== undefined && isCatalogHtml && isCacheableContent && !headers.has("Set-Cookie");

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
            ? (headers.set("Cache-Control", "private, no-cache"), headers.delete("Cache-Tag"))
            : undefined;

  const hasInlineCss =
    (INLINE_STYLESHEET_RE !== null && inlineCss.css.length > 0) ||
    (HOME_STYLESHEET_RE !== null && homeCss.css.length > 0);

  const body =
    hasInlineCss && isHtmlResponse(response)
      ? await inlineStylesheet(response, headers, url.pathname)
      : response.body;

  const finalResponse = new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });

  const _stored = shouldStoreTrackingCanonical
    ? await scheduleBackground(
        tracking.cache.put(
          tracking.canonicalRequest,
          buildCacheableTrackingResponse(finalResponse.clone(), tracking.canonicalUrl.pathname),
        ),
      )
    : undefined;

  return finalResponse;
};

const resolveTrackingCache = (request: Request): Omit<TrackingCacheContext, "lookupMs"> | null => {
  const url = request.method === "GET" ? new URL(request.url) : null;
  const canonicalUrl = url && isCatalogPath(url.pathname) ? stripTrackingParams(url) : null;

  const cache =
    url && canonicalUrl && canonicalUrl.search !== url.search && isCacheableSearch(canonicalUrl)
      ? getDefaultCache()
      : null;

  return cache && canonicalUrl
    ? {
        cache,
        canonicalUrl,
        canonicalRequest: new Request(canonicalUrl.toString(), { method: "GET" }),
      }
    : null;
};

const matchTrackingCache = async (context: Omit<TrackingCacheContext, "lookupMs">) => {
  try {
    return await context.cache.match(context.canonicalRequest);
  } catch (error) {
    console.debug("store tracking cache match failed", error);

    return undefined;
  }
};

export default [
  async (event: RequestEvent, next: () => Promise<Response>) => {
    const trackingBase = resolveTrackingCache(event.request);
    const lookupStart = trackingBase ? performance.now() : 0;
    const cached = trackingBase ? await matchTrackingCache(trackingBase) : undefined;
    const lookupMs = trackingBase ? performance.now() - lookupStart : 0;

    return cached
      ? buildTrackingHitResponse(cached, lookupMs)
      : (async () => {
          const start = performance.now();
          const response = await api(event.request, next);
          const durationMs = performance.now() - start;

          return applyHeaders(
            event.request,
            response,
            durationMs,
            trackingBase ? { ...trackingBase, lookupMs } : undefined,
          );
        })();
  },
];
