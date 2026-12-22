import {
  StoreCatalog,
  StoreProductCard,
  StoreProductLookup,
  StoreProductNotFound,
} from "@amerik/contracts";
import type * as Cloudflare from "@alchemy.run/cloudflare";
import type { RuntimeContext } from "alchemy";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import { SchemaBinary } from "effect/encoding";
import { HttpClientRequest, HttpServerRequest, HttpServerResponse } from "effect/http";

export const CATALOG_CACHE_CONTROL =
  "public, max-age=15, s-maxage=604800, stale-while-revalidate=2592000";

export const IMAGE_CACHE_CONTROL = "public, max-age=31536000, immutable";

export const NO_STORE_CACHE_CONTROL = "no-store";

export const PRIVATE_NO_STORE_CACHE_CONTROL = "private, no-store";

export const SCHEMA_BINARY_CONTENT_TYPE = "application/vnd.effect.rpc+schema-binary";

export const CATALOG_CACHE_TAG = "catalog";

export const SEARCH_CACHE_TAG = "search";

export const IMAGES_CACHE_TAG = "images";

export const STORE_CATALOG_PATH = "/store/catalog";

export const STORE_CATALOG_BIN_PATH = "/store/catalog.bin";

export type CacheOutcome = "HIT" | "MISS" | "BYPASS";

const INTERNAL_ORIGIN = "https://api.internal";

const HIT_STATUSES = new Set(["hit", "stale", "updating", "revalidated"]);

const StoreSearchResults = Schema.Array(StoreProductCard);

const catalogBinaryCodec = SchemaBinary.toCodec(StoreCatalog);

const productBinaryCodec = SchemaBinary.toCodec(StoreProductLookup);

const searchBinaryCodec = SchemaBinary.toCodec(StoreSearchResults);

const catalogJsonCodec = Schema.fromJsonString(StoreCatalog);

const productJsonCodec = Schema.fromJsonString(StoreProductLookup);

const searchJsonCodec = Schema.fromJsonString(StoreSearchResults);

const sanitizeTagValue = (value: string) =>
  encodeURIComponent(value.trim().toLowerCase()).slice(0, 200);

export const productCacheTag = (slug: string) => `product:${sanitizeTagValue(slug)}`;

export const imageCacheTag = (key: string) => `img:${sanitizeTagValue(key)}`;

const storeProductPath = (slug: string) => `/store/products/${encodeURIComponent(slug)}`;

const storeSearchPath = (query: string) => `/store/search?q=${encodeURIComponent(query)}`;

const catalogTagsFor = (slugs?: ReadonlyArray<string>): ReadonlyArray<string> => [
  ...new Set([
    CATALOG_CACHE_TAG,
    ...(slugs ?? []).flatMap((slug) => (slug.trim().length > 0 ? [productCacheTag(slug)] : [])),
  ]),
];

export const isSchemaBinaryHeader = (header: string | undefined) =>
  (header ?? "").toLowerCase().includes("schema-binary");

const cacheOutcomeFromHeader = (cfCacheStatus: string | undefined): CacheOutcome =>
  cfCacheStatus !== undefined && HIT_STATUSES.has(cfCacheStatus.trim().toLowerCase())
    ? "HIT"
    : "MISS";

const formatServerTiming = (durationMs: number, outcome: CacheOutcome) =>
  `api;dur=${Math.max(0, Math.round(durationMs))}, cache;desc=${outcome}`;

class RequestCacheStatus extends Context.Service<RequestCacheStatus, Ref.Ref<CacheOutcome>>()(
  "amerik/RequestCacheStatus",
) {}

const recordCacheOutcome = (outcome: CacheOutcome) =>
  Effect.serviceOption(RequestCacheStatus).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.void,
        onSome: (statusRef) => Ref.set(statusRef, outcome),
      }),
    ),
  );

export class EdgeCacheUnavailable extends Data.TaggedError("EdgeCacheUnavailable")<{
  readonly reason: string;
}> {}

export const withServerTiming = Effect.fn("withServerTiming")(function* withServerTiming<E, R>(
  effect: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>,
  defaultOutcome: CacheOutcome = "BYPASS",
) {
  const startMs = yield* Clock.currentTimeMillis;
  const statusRef = yield* Ref.make<CacheOutcome>(defaultOutcome);
  const response = yield* Effect.provideService(effect, RequestCacheStatus, statusRef);
  const endMs = yield* Clock.currentTimeMillis;
  const outcome = yield* Ref.get(statusRef);

  return HttpServerResponse.setHeader(
    response,
    "server-timing",
    formatServerTiming(endMs - startMs, outcome),
  );
});

const encodeStoreResponse = Effect.fn("encodeStoreResponse")(function* encodeStoreResponse<A>(
  value: A,
  binaryCodec: Schema.Codec<A, Uint8Array<ArrayBuffer>>,
  jsonCodec: Schema.Codec<A, string>,
  tags: ReadonlyArray<string>,
  forceBinary = false,
) {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const wantsBinary = forceBinary || isSchemaBinaryHeader(request.headers.accept);

  const headers = forceBinary
    ? {
        "cache-control": CATALOG_CACHE_CONTROL,
        "cache-tag": tags.join(","),
      }
    : {
        "cache-control": CATALOG_CACHE_CONTROL,
        "cache-tag": tags.join(","),
        vary: "Accept",
      };

  return wantsBinary
    ? HttpServerResponse.uint8Array(
        yield* Schema.encodeEffect(binaryCodec)(value).pipe(Effect.orDie),
        {
          contentType: SCHEMA_BINARY_CONTENT_TYPE,
          headers,
        },
      )
    : HttpServerResponse.text(yield* Schema.encodeEffect(jsonCodec)(value).pipe(Effect.orDie), {
        contentType: "application/json; charset=utf-8",
        headers,
      });
});

export const encodeCatalogResponse = (catalog: StoreCatalog, forceBinary = false) =>
  encodeStoreResponse(
    catalog,
    catalogBinaryCodec,
    catalogJsonCodec,
    [CATALOG_CACHE_TAG],
    forceBinary,
  );

export const encodeProductResponse = (
  slug: string,
  detail: StoreProductLookup,
  forceBinary = false,
) =>
  encodeStoreResponse(
    detail,
    productBinaryCodec,
    productJsonCodec,
    Match.valueTags(detail, {
      Product: ({ product }) =>
        product.slug !== slug
          ? [CATALOG_CACHE_TAG, productCacheTag(slug), productCacheTag(product.slug)]
          : [CATALOG_CACHE_TAG, productCacheTag(slug)],
      Redirect: () => [CATALOG_CACHE_TAG, productCacheTag(slug)],
    }),
    forceBinary,
  );

export const encodeSearchResponse = (results: ReadonlyArray<StoreProductCard>) =>
  encodeStoreResponse(results, searchBinaryCodec, searchJsonCodec, [
    CATALOG_CACHE_TAG,
    SEARCH_CACHE_TAG,
  ]);

export interface EdgeCacheService {
  readonly getCatalog: <E, R>(
    load: () => Effect.Effect<StoreCatalog, E, R>,
  ) => Effect.Effect<StoreCatalog, E, R>;
  readonly getProduct: <E, R>(
    slug: string,
    load: () => Effect.Effect<StoreProductLookup, E | StoreProductNotFound, R>,
  ) => Effect.Effect<StoreProductLookup, E | StoreProductNotFound, R>;
  readonly searchProducts: <E, R>(
    query: string,
    load: () => Effect.Effect<ReadonlyArray<StoreProductCard>, E, R>,
  ) => Effect.Effect<ReadonlyArray<StoreProductCard>, E, R>;
  readonly purgeCatalog: (slugs?: ReadonlyArray<string>) => Effect.Effect<void>;
}

export class EdgeCache extends Context.Service<EdgeCache, EdgeCacheService>()("amerik/EdgeCache") {}

export const purgeCatalogCache = (slugs?: ReadonlyArray<string>) =>
  Effect.serviceOption(EdgeCache).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.void,
        onSome: (cache) => cache.purgeCatalog(slugs),
      }),
    ),
  );

const decodeLoopbackPayload = <A>(
  contentType: string | undefined,
  bytes: Uint8Array,
  binaryCodec: Schema.Codec<A, Uint8Array<ArrayBuffer>>,
  jsonCodec: Schema.Codec<A, string>,
) =>
  isSchemaBinaryHeader(contentType)
    ? Schema.decodeEffect(binaryCodec)(new Uint8Array(bytes))
    : Schema.decodeEffect(jsonCodec)(new TextDecoder().decode(bytes));

export interface WorkersLoopbackAdapter {
  readonly fetch: (request: HttpClientRequest.HttpClientRequest) => Effect.Effect<
    {
      readonly status: number;
      readonly headers: Readonly<Record<string, string | undefined>>;
      readonly bytes: Uint8Array;
    },
    EdgeCacheUnavailable
  >;
  readonly purge: (tags: ReadonlyArray<string>) => Effect.Effect<void>;
}

export const makeLoopbackEdgeCache = (adapter: WorkersLoopbackAdapter): EdgeCacheService => {
  const fetchCached = <A, E, R>(
    path: string,
    binaryCodec: Schema.Codec<A, Uint8Array<ArrayBuffer>>,
    jsonCodec: Schema.Codec<A, string>,
    load: () => Effect.Effect<A, E, R>,
    onNotFound?: () => Effect.Effect<never, E>,
  ): Effect.Effect<A, E, R> =>
    Effect.gen(function* readThrough() {
      const request = HttpClientRequest.get(`${INTERNAL_ORIGIN}${path}`).pipe(
        HttpClientRequest.setHeader("accept", SCHEMA_BINARY_CONTENT_TYPE),
      );

      const response = yield* Effect.option(adapter.fetch(request));

      return yield* Option.match(response, {
        onNone: () =>
          Effect.gen(function* fallback() {
            yield* recordCacheOutcome("MISS");

            return yield* load();
          }),
        onSome: (res) =>
          res.status === 404 && onNotFound !== undefined
            ? Effect.gen(function* notFound() {
                yield* recordCacheOutcome("MISS");

                return yield* onNotFound();
              })
            : res.status === 200
              ? decodeLoopbackPayload(
                  res.headers["content-type"],
                  res.bytes,
                  binaryCodec,
                  jsonCodec,
                ).pipe(
                  Effect.tap(() =>
                    recordCacheOutcome(cacheOutcomeFromHeader(res.headers["cf-cache-status"])),
                  ),
                  Effect.catchCause(() => recordCacheOutcome("MISS").pipe(Effect.andThen(load()))),
                )
              : recordCacheOutcome("MISS").pipe(Effect.andThen(load())),
      });
    });

  return {
    getCatalog: (load) =>
      fetchCached(STORE_CATALOG_PATH, catalogBinaryCodec, catalogJsonCodec, load),
    getProduct: (slug, load) =>
      fetchCached(storeProductPath(slug), productBinaryCodec, productJsonCodec, load, () =>
        Effect.fail(new StoreProductNotFound({ slug })),
      ),
    searchProducts: (query, load) =>
      fetchCached(storeSearchPath(query), searchBinaryCodec, searchJsonCodec, load),
    purgeCatalog: (slugs) => adapter.purge([...catalogTagsFor(slugs)]),
  };
};

export interface StoreCachePurgeConfig {
  readonly publicUrl: string;
  readonly secret: Redacted.Redacted<string>;
}

const purgeStoreCache = (
  config: StoreCachePurgeConfig,
  tags: ReadonlyArray<string>,
): Effect.Effect<void> => {
  const baseUrl = config.publicUrl.trim().replace(/\/+$/u, "");
  const secret = Redacted.value(config.secret);

  return baseUrl.length === 0 || secret.length === 0 || tags.length === 0
    ? Effect.void
    : Effect.tryPromise({
        try: () =>
          fetch(`${baseUrl}/_internal/cache-purge`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-cache-purge-secret": secret,
            },
            body: JSON.stringify({ tags: [...tags] }),
            signal: AbortSignal.timeout(3000),
          }),
        catch: (error) => new EdgeCacheUnavailable({ reason: String(error) }),
      }).pipe(
        Effect.flatMap((response) =>
          response.ok
            ? Effect.void
            : Effect.logDebug("store cache purge returned non-ok status", {
                status: response.status,
              }),
        ),
        Effect.catchTag("EdgeCacheUnavailable", (error) =>
          Effect.logDebug("store cache purge failed", { reason: error.reason }),
        ),
      );
};

export const cloudflareEdgeCacheLayer = (
  workerCache: Cloudflare.CacheClient,
  workerContext: Cloudflare.WorkerExecutionContextService,
  runtime: Layer.Layer<RuntimeContext>,
  storePurge?: StoreCachePurgeConfig,
): Layer.Layer<EdgeCache> =>
  Layer.effect(
    EdgeCache,
    Effect.gen(function* makeCloudflareCache() {
      const runtimeContext = yield* Layer.build(runtime);
      const provideRuntime = Effect.provideContext(runtimeContext);

      return makeLoopbackEdgeCache({
        fetch: (request) =>
          workerContext.exports.default().pipe(
            Effect.flatMap((fetcher) => fetcher.fetch(request)),
            Effect.flatMap((response) =>
              response.arrayBuffer.pipe(
                Effect.map((buffer) => ({
                  status: response.status,
                  headers: response.headers,
                  bytes: new Uint8Array(buffer),
                })),
              ),
            ),
            provideRuntime,
            Effect.mapError((error) => new EdgeCacheUnavailable({ reason: String(error) })),
          ),
        purge: (tags) => {
          const purgeWorker: Effect.Effect<void> = workerCache.purge({ tags: [...tags] }).pipe(
            provideRuntime,
            Effect.asVoid,
            Effect.catchTag("CachePurgeError", (error) =>
              Effect.logDebug("workers cache purge unavailable", { message: error.message }),
            ),
          );

          const purgeStore: Effect.Effect<void> =
            storePurge !== undefined ? purgeStoreCache(storePurge, tags) : Effect.void;

          return Effect.all([purgeWorker, purgeStore], { concurrency: "unbounded", discard: true });
        },
      });
    }),
  );

export interface MemoryWorkersCacheEntry {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly tags: ReadonlySet<string>;
}

export const makeMemoryEdgeCache = () => {
  const entries = new Map<string, MemoryWorkersCacheEntry>();
  const purgeHistory: Array<ReadonlyArray<string>> = [];
  let hits = 0;
  let misses = 0;

  const readOrFill = <A, E, R>(
    key: string,
    tags: ReadonlyArray<string>,
    binaryCodec: Schema.Codec<A, Uint8Array<ArrayBuffer>>,
    load: () => Effect.Effect<A, E, R>,
  ): Effect.Effect<A, E, R> =>
    Effect.gen(function* readMemory() {
      const existing = entries.get(key);

      return yield* Option.match(Option.fromNullishOr(existing), {
        onSome: (cached) =>
          Effect.gen(function* hit() {
            hits += 1;
            yield* recordCacheOutcome("HIT");

            return yield* Schema.decodeEffect(binaryCodec)(cached.bytes).pipe(Effect.orDie);
          }),
        onNone: () =>
          Effect.gen(function* miss() {
            misses += 1;
            yield* recordCacheOutcome("MISS");
            const value = yield* load();
            const encoded = yield* Schema.encodeEffect(binaryCodec)(value).pipe(Effect.orDie);

            entries.set(key, {
              bytes: new Uint8Array(encoded),
              tags: new Set(tags.map((tag) => tag.toLowerCase())),
            });

            return value;
          }),
      });
    });

  const service: EdgeCacheService = {
    getCatalog: (load) =>
      readOrFill(STORE_CATALOG_PATH, [CATALOG_CACHE_TAG], catalogBinaryCodec, load),
    getProduct: (slug, load) =>
      readOrFill(
        storeProductPath(slug),
        [CATALOG_CACHE_TAG, productCacheTag(slug)],
        productBinaryCodec,
        load,
      ),
    searchProducts: (query, load) =>
      readOrFill(
        storeSearchPath(query),
        [CATALOG_CACHE_TAG, SEARCH_CACHE_TAG],
        searchBinaryCodec,
        load,
      ),
    purgeCatalog: (slugs) =>
      Effect.sync(() => {
        const tags = catalogTagsFor(slugs);
        const normalized = new Set(tags.map((tag) => tag.toLowerCase()));
        purgeHistory.push(tags);

        for (const [key, entry] of entries) {
          const matched = [...entry.tags].some((tag) => normalized.has(tag));

          const _deleted = matched ? entries.delete(key) : false;
        }
      }),
  };

  return {
    service,
    layer: Layer.succeed(EdgeCache, service),
    stats: () => ({ hits, misses, size: entries.size }),
    purgeHistory: () => purgeHistory,
    entries: () => entries,
  };
};
