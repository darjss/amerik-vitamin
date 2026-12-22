import routes from "virtual:file-routes";
import type { RequestEvent } from "@solidjs/web";
import { createAPIHandler } from "filesystem-routing/api";

import { PUBLIC_INFO_PATHS, REDIRECT_CACHE_CONTROL } from "./lib/seo";

const api = createAPIHandler(routes);

const PRIVATE_PREFIXES = [
  "/_internal/",
  "/checkout",
  "/pay/",
  "/order/",
  "/_server",
  "/rpc",
] as const;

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

const cacheTagFor = (pathname: string) => {
  const productMatch = /^\/p\/([^/]+)$/u.exec(pathname);

  return productMatch ? `catalog,product:${productMatch[1]}` : "catalog";
};

const isHtmlResponse = (response: Response) =>
  (response.headers.get("content-type") ?? "").toLowerCase().includes("text/html");

const applyHeaders = (request: Request, response: Response, durationMs: number) => {
  const url = new URL(request.url);
  const headers = new Headers(response.headers);
  const existingTiming = headers.get("Server-Timing");
  const ssrTiming = `store-ssr;dur=${durationMs.toFixed(1)}`;

  headers.set("Server-Timing", existingTiming ? `${existingTiming}, ${ssrTiming}` : ssrTiming);

  const shouldNoStore = isPrivatePath(url.pathname);

  const shouldCacheRedirect =
    !shouldNoStore &&
    request.method === "GET" &&
    response.status === 301 &&
    !headers.has("Cache-Control");

  const shouldEdgeCache =
    !shouldNoStore &&
    request.method === "GET" &&
    response.status === 200 &&
    isCatalogPath(url.pathname) &&
    isHtmlResponse(response) &&
    url.search.length === 0;

  const _cacheApplied = shouldNoStore
    ? headers.set("Cache-Control", "private, no-store")
    : shouldCacheRedirect
      ? headers.set("Cache-Control", REDIRECT_CACHE_CONTROL)
      : shouldEdgeCache
        ? (headers.set(
            "Cache-Control",
            "public, max-age=30, s-maxage=604800, stale-while-revalidate=2592000",
          ),
          headers.set("Cache-Tag", cacheTagFor(url.pathname)))
        : undefined;

  return new Response(response.body, {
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
