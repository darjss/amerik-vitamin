import { StoreProductNotFound } from "@amerik/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Redacted from "effect/Redacted";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import { getStoreProduct, listStoreCatalog, searchStoreProducts } from "../domain/storefront";
import { authRoute, type authSettings } from "../providers/auth";
import { servePhoto } from "../providers/drafts";
import { khanHeartbeatRoute, khanSmsRoute } from "../providers/khan-sms";
import { qpayCallback } from "../providers/qpay";
import { tuWebhookRoute } from "../providers/tu-delivery";
import {
  encodeCatalogResponse,
  encodeProductResponse,
  encodeSearchResponse,
  NO_STORE_CACHE_CONTROL,
  purgeCatalogCache,
  STORE_CATALOG_BIN_PATH,
  STORE_CATALOG_PATH,
  withServerTiming,
} from "./edge-cache";
import { pingDatabase } from "./health";
import { paymentLinkRoute } from "./payment-links";

export interface ApiRoutesDependencies {
  readonly auth: Effect.Success<typeof authSettings>;
  readonly bucket: Parameters<typeof servePhoto>[0];
  readonly dispatch: Effect.Effect<void>;
  readonly khanSmsSecret: Redacted.Redacted<string>;
  readonly paymentSecret: Redacted.Redacted<string>;
  readonly tuWebhookSecret: Redacted.Redacted<string>;
}

export const apiRoutes = (deps: ApiRoutesDependencies) => {
  const health = withServerTiming(
    pingDatabase.pipe(
      Effect.as(
        HttpServerResponse.jsonUnsafe(
          { ok: true },
          { headers: { "cache-control": NO_STORE_CACHE_CONTROL } },
        ),
      ),
      Effect.catchTag("DatabaseUnavailable", () =>
        Effect.succeed(
          HttpServerResponse.jsonUnsafe(
            { ok: false },
            { status: 503, headers: { "cache-control": NO_STORE_CACHE_CONTROL } },
          ),
        ),
      ),
    ),
    "BYPASS",
  );

  const storeCatalogRoute = withServerTiming(
    listStoreCatalog().pipe(Effect.flatMap((catalog) => encodeCatalogResponse(catalog))),
    "MISS",
  );

  const storeCatalogBinRoute = withServerTiming(
    listStoreCatalog().pipe(Effect.flatMap((catalog) => encodeCatalogResponse(catalog, true))),
    "MISS",
  );

  const storeProductRoute = withServerTiming(
    Effect.gen(function* handleProduct() {
      const params = yield* HttpRouter.params;
      const rawSlug = params.slug ?? "";
      const isBinary = rawSlug.endsWith(".bin");
      const trimmedSlug = isBinary ? rawSlug.slice(0, -4) : rawSlug;

      const slug = yield* Effect.try({
        try: () => decodeURIComponent(trimmedSlug),
        catch: () => new StoreProductNotFound({ slug: trimmedSlug }),
      });

      const detail = yield* getStoreProduct(slug);

      return yield* encodeProductResponse(slug, detail, isBinary);
    }).pipe(
      Effect.catchTag("StoreProductNotFound", ({ slug }) =>
        Effect.succeed(
          HttpServerResponse.jsonUnsafe(
            { ok: false, error: "not_found", slug },
            { status: 404, headers: { "cache-control": NO_STORE_CACHE_CONTROL } },
          ),
        ),
      ),
    ),
    "MISS",
  );

  const storeSearchRoute = withServerTiming(
    Effect.gen(function* handleSearch() {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const query = new URL(request.url, "http://local").searchParams.get("q") ?? "";
      const results = yield* searchStoreProducts(query);

      return yield* encodeSearchResponse(results);
    }),
    "MISS",
  );

  return Layer.mergeAll(
    HttpRouter.add("GET", STORE_CATALOG_PATH, storeCatalogRoute),
    HttpRouter.add("GET", STORE_CATALOG_BIN_PATH, storeCatalogBinRoute),
    HttpRouter.add("GET", "/store/products/:slug", storeProductRoute),
    HttpRouter.add("GET", "/store/search", storeSearchRoute),
    HttpRouter.add(
      "POST",
      "/webhooks/tu",
      Effect.addFinalizer(() => deps.dispatch).pipe(
        Effect.andThen(tuWebhookRoute(deps.tuWebhookSecret)),
      ),
    ),
    HttpRouter.add("GET", "/img/*", withServerTiming(servePhoto(deps.bucket), "MISS")),
    HttpRouter.add("*", "/api/auth/*", authRoute(deps.auth)),
    HttpRouter.add("GET", "/health", health),
    HttpRouter.add(
      "POST",
      "/khan-sms",
      Effect.addFinalizer(() => deps.dispatch).pipe(
        Effect.andThen(khanSmsRoute(deps.khanSmsSecret)),
        Effect.tap(() => purgeCatalogCache()),
      ),
    ),
    HttpRouter.add("POST", "/khan-sms/heartbeat", khanHeartbeatRoute(deps.khanSmsSecret)),
    HttpRouter.add(
      "GET",
      "/pay/:code",
      withServerTiming(paymentLinkRoute(deps.paymentSecret), "BYPASS"),
    ),
    HttpRouter.add(
      "*",
      "/qpay/callback",
      Effect.addFinalizer(() => deps.dispatch).pipe(
        Effect.andThen(qpayCallback),
        Effect.map(HttpServerResponse.setHeader("cache-control", NO_STORE_CACHE_CONTROL)),
        Effect.tap(() => purgeCatalogCache()),
      ),
    ),
  );
};
