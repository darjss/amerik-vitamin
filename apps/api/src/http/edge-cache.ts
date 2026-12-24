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

interface StoreCodec<A> {
  readonly binary: Schema.Codec<A, Uint8Array<ArrayBuffer>>;
  readonly json: Schema.Codec<A, string>;
}

const catalogCodec: StoreCodec<StoreCatalog> = {
  binary: SchemaBinary.toCodec(StoreCatalog),
  json: Schema.fromJsonString(StoreCatalog),
};

const productCodec: StoreCodec<StoreProductLookup> = {
  binary: SchemaBinary.toCodec(StoreProductLookup),
  json: Schema.fromJsonString(StoreProductLookup),
};

const StoreSearchResults = Schema.Array(StoreProductCard);

const searchCodec: StoreCodec<typeof StoreSearchResults.Type> = {
  binary: SchemaBinary.toCodec(StoreSearchResults),
  json: Schema.fromJsonString(StoreSearchResults),
};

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
  codec: StoreCodec<A>,
  tags: ReadonlyArray<string>,
  forceBinary = false,
) {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const wantsBinary = forceBinary || isSchemaBinaryHeader(request.headers.accept);

  const cacheHeaders = {
    "cache-control": CATALOG_CACHE_CONTROL,
    "cache-tag": tags.join(","),
  };

  const headers = forceBinary ? cacheHeaders : { ...cacheHeaders, vary: "Accept" };

  return wantsBinary
    ? HttpServerResponse.uint8Array(
        yield* Schema.encodeEffect(codec.binary)(value).pipe(Effect.orDie),
        { contentType: SCHEMA_BINARY_CONTENT_TYPE, headers },
      )
    : HttpServerResponse.text(yield* Schema.encodeEffect(codec.json)(value).pipe(Effect.orDie), {
        contentType: "application/json; charset=utf-8",
        headers,
      });
});

export const encodeCatalogResponse = (catalog: StoreCatalog, forceBinary = false) =>
  encodeStoreResponse(catalog, catalogCodec, [CATALOG_CACHE_TAG], forceBinary);

export const encodeProductResponse = (
  slug: string,
  detail: StoreProductLookup,
  forceBinary = false,
) =>
  encodeStoreResponse(
    detail,
    productCodec,
    catalogTagsFor([
      slug,
      ...Match.valueTags(detail, {
        Product: ({ product }) => [product.slug],
        Redirect: () => [],
      }),
    ]),
    forceBinary,
  );

export const encodeSearchResponse = (results: ReadonlyArray<StoreProductCard>) =>
  encodeStoreResponse(results, searchCodec, [CATALOG_CACHE_TAG, SEARCH_CACHE_TAG]);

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
    codec: StoreCodec<A>,
    load: () => Effect.Effect<A, E, R>,
    onNotFound: () => Effect.Effect<A, E, R> = load,
  ): Effect.Effect<A, E, R> =>
    Effect.gen(function* readThrough() {
      const request = HttpClientRequest.get(`${INTERNAL_ORIGIN}${path}`).pipe(
        HttpClientRequest.setHeader("accept", SCHEMA_BINARY_CONTENT_TYPE),
      );

      const missed = (fallback: () => Effect.Effect<A, E, R>) =>
        Effect.andThen(recordCacheOutcome("MISS"), Effect.suspend(fallback));

      const response = yield* Effect.option(adapter.fetch(request));

      return yield* Option.match(response, {
        onNone: () => missed(load),
        onSome: ({ status, headers, bytes }) =>
          status === 200
            ? (isSchemaBinaryHeader(headers["content-type"])
                ? Schema.decodeEffect(codec.binary)(new Uint8Array(bytes))
                : Schema.decodeEffect(codec.json)(new TextDecoder().decode(bytes))
              ).pipe(
                Effect.tap(() =>
                  recordCacheOutcome(cacheOutcomeFromHeader(headers["cf-cache-status"])),
                ),
                Effect.catchCause(() => missed(load)),
              )
            : missed(status === 404 ? onNotFound : load),
      });
    });

  return {
    getCatalog: (load) => fetchCached(STORE_CATALOG_PATH, catalogCodec, load),
    getProduct: (slug, load) =>
      fetchCached(storeProductPath(slug), productCodec, load, () =>
        Effect.fail(new StoreProductNotFound({ slug })),
      ),
    searchProducts: (query, load) => fetchCached(storeSearchPath(query), searchCodec, load),
    purgeCatalog: (slugs) => adapter.purge(catalogTagsFor(slugs)),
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

export const makeMemoryEdgeCache = () => {
  const entries = new Map<
    string,
    { readonly bytes: Uint8Array<ArrayBuffer>; readonly tags: ReadonlyArray<string> }
  >();

  const purgeHistory: Array<ReadonlyArray<string>> = [];
  let hits = 0;

  const readOrFill = <A, E, R>(
    key: string,
    tags: ReadonlyArray<string>,
    codec: StoreCodec<A>,
    load: () => Effect.Effect<A, E, R>,
  ): Effect.Effect<A, E, R> =>
    Option.match(Option.fromNullishOr(entries.get(key)), {
      onSome: (cached) =>
        Effect.gen(function* hit() {
          hits += 1;
          yield* recordCacheOutcome("HIT");

          return yield* Schema.decodeEffect(codec.binary)(cached.bytes).pipe(Effect.orDie);
        }),
      onNone: () =>
        Effect.gen(function* miss() {
          yield* recordCacheOutcome("MISS");
          const value = yield* load();
          const encoded = yield* Schema.encodeEffect(codec.binary)(value).pipe(Effect.orDie);
          entries.set(key, { bytes: new Uint8Array(encoded), tags });

          return value;
        }),
    });

  const layer = Layer.succeed(EdgeCache, {
    getCatalog: (load) => readOrFill(STORE_CATALOG_PATH, [CATALOG_CACHE_TAG], catalogCodec, load),
    getProduct: (slug, load) =>
      readOrFill(storeProductPath(slug), catalogTagsFor([slug]), productCodec, load),
    searchProducts: (query, load) =>
      readOrFill(storeSearchPath(query), [CATALOG_CACHE_TAG, SEARCH_CACHE_TAG], searchCodec, load),
    purgeCatalog: (slugs) =>
      Effect.sync(() => {
        const purged = catalogTagsFor(slugs);
        purgeHistory.push(purged);

        for (const [key, { tags }] of entries) {
          const _deleted = tags.some((tag) => purged.includes(tag)) && entries.delete(key);
        }
      }),
  });

  return { layer, hits: () => hits, purgeHistory };
};
