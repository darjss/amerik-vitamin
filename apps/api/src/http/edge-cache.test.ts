import {
  Api,
  Authenticated,
  CurrentUser,
  PaymentId,
  Phone,
  type ProductId,
  QPayUnavailable,
  StoreCatalog,
  TooManyTries,
  TuDeliveryUnavailable,
} from "@amerik/contracts";
import { QPayPort, TelegramPort, TuDeliveryPort } from "@amerik/core";
import { Database, schema } from "@amerik/db";
import { RuntimeContext } from "alchemy";
import { isNotNull } from "drizzle-orm";
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as Redacted from "effect/Redacted";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import { SchemaBinary } from "effect/encoding";
import {
  HttpClient,
  HttpClientResponse,
  HttpRouter,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";
import * as RpcClient from "effect/rpc/RpcClient";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as RpcServer from "effect/rpc/RpcServer";
import { beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";

import { Drafts, servePhoto } from "../providers/drafts.ts";
import {
  CATALOG_CACHE_CONTROL,
  CATALOG_CACHE_TAG,
  EdgeCacheUnavailable,
  IMAGE_CACHE_CONTROL,
  IMAGES_CACHE_TAG,
  NO_STORE_CACHE_CONTROL,
  PRIVATE_NO_STORE_CACHE_CONTROL,
  SCHEMA_BINARY_CONTENT_TYPE,
  SEARCH_CACHE_TAG,
  STORE_CATALOG_PATH,
  encodeCatalogResponse,
  encodeProductResponse,
  encodeSearchResponse,
  imageCacheTag,
  isSchemaBinaryHeader,
  makeLoopbackEdgeCache,
  makeMemoryEdgeCache,
  productCacheTag,
  withServerTiming,
} from "./edge-cache.ts";
import { openTestShop, utcDate } from "../test-shop.ts";
import { paymentLinkRoute } from "./payment-links.ts";
import * as Rpc from "./rpc.ts";
import {
  getStoreProduct,
  listStoreCatalog,
  placeStoreOrder,
  searchStoreProducts,
} from "../domain/storefront.ts";

const PAYMENT_SECRET = Redacted.make("edge-cache-test-secret");

const FIXED_ISO = "2026-12-21T08:00:00.000Z";

const catalogBinaryCodec = SchemaBinary.toCodec(StoreCatalog);

class TestHttpFailure extends Data.TaggedError("TestHttpFailure")<{ readonly reason: string }> {}

const StubServices = Layer.mergeAll(
  Layer.succeed(QPayPort, {
    createInvoice: () => Effect.fail(new QPayUnavailable()),
    checkInvoice: () => Effect.fail(new QPayUnavailable()),
  }),
  Layer.succeed(TelegramPort, { send: () => Effect.void }),
  Layer.succeed(TuDeliveryPort, {
    validateZone: () => Effect.void,
    dispatchOrder: () => Effect.fail(new TuDeliveryUnavailable()),
  }),
  Layer.succeed(Rpc.FindOrderLimit, { allows: () => Effect.succeed(false) }),
  Layer.succeed(RuntimeContext, {} as never),
  Layer.succeed(Drafts, {
    workflow: { create: () => Effect.die("unused"), get: () => Effect.die("unused") } as never,
    bucket: { get: () => Effect.succeed(null), put: () => Effect.die("unused") } as never,
    origin: "https://img.amerikvitamin.mn",
  }),
  Layer.succeed(
    Authenticated,
    Authenticated.of((effect) =>
      Effect.provideService(effect, CurrentUser, {
        email: "admin@amerikvitamin.mn",
        role: "owner",
      }),
    ),
  ),
);

interface CapturedExchange {
  readonly contentType: string | null;
  readonly serverTiming: string | null;
  readonly cacheControl: string | null;
  readonly responseBytes: number;
}

describe("edge-cache, binary RPC, and storefront perf", () => {
  const { run, query, createProduct, insertOrder } = openTestShop();
  let db: typeof Database.Service;
  let d3Id: ProductId;
  let d3LargeId: ProductId;
  let magId: ProductId;

  beforeAll(async () => {
    db = await run(Database);

    const createNowProduct = (
      line: string,
      potency: string,
      count: number,
      slug: string,
      price: number,
      stock: number,
    ) =>
      createProduct(slug, {
        line,
        potency,
        count,
        name: `NOW Foods ${line} ${potency} ${count}`,
        nameMn: `NOW Foods ${line} ${potency} ${count} ширхэг`,
        price,
        stock,
        description: `${line} ${potency} хүнсний нэмэлт бүтээгдэхүүн`,
        images: [`https://img.amerikvitamin.mn/${slug}.jpg`],
      });

    d3Id = await createNowProduct("Vitamin D-3", "5000 IU", 120, "now-d3-5000-120", 45000, 16);

    d3LargeId = await createNowProduct("Vitamin D-3", "5000 IU", 240, "now-d3-5000-240", 78000, 8);

    magId = await createNowProduct(
      "Magnesium Glycinate",
      "200 mg",
      180,
      "now-magnesium-180",
      62000,
      8,
    );
    await createNowProduct("Omega-3 Fish Oil", "1000 mg", 200, "now-omega-3-200", 54000, 5);

    await query(() =>
      Effect.all([
        db.insert(schema.slugHistory).values({ slug: "old-now-d3-slug", productId: d3Id }),
        db
          .insert(schema.productTwins)
          .values({ productId: d3Id, twinProductId: d3LargeId, priority: 1 }),
      ]),
    );
  });

  beforeEach(() =>
    query(() =>
      Effect.all([
        db.delete(schema.stockMoves).where(isNotNull(schema.stockMoves.orderId)),
        db.delete(schema.orderEvents),
        db.delete(schema.paymentLinks),
        db.delete(schema.payments),
        db.delete(schema.orderLines),
        db.delete(schema.orders),
        db.delete(schema.outbox),
      ]),
    ),
  );

  const makeWebHandler = (memoryCache: ReturnType<typeof makeMemoryEdgeCache>) => {
    const baseLayer = Layer.mergeAll(Layer.succeed(Database, db), StubServices, memoryCache.layer);
    const dispatchLog: Array<boolean> = [];

    const rpcDeps = Layer.mergeAll(Rpc.ApiHandlers, Rpc.HideDefectsLive).pipe(
      Layer.provideMerge(Rpc.domainServices(PAYMENT_SECRET)),
      Layer.provideMerge(baseLayer),
    );

    const rpcEffect = withServerTiming(
      Effect.gen(function* serveRpc() {
        const dirty = yield* Ref.make(false);

        yield* Effect.addFinalizer(() =>
          Effect.flatMap(Ref.get(dirty), (needsDispatch) =>
            Effect.sync(() => {
              dispatchLog.push(needsDispatch);
            }),
          ),
        );

        return yield* Effect.flatten(RpcServer.toHttpEffect(Api)).pipe(
          Effect.provideService(Rpc.OutboxDirty, dirty),
          Effect.map(HttpServerResponse.setHeader("cache-control", NO_STORE_CACHE_CONTROL)),
        );
      }),
      "BYPASS",
    );

    const routes = Layer.mergeAll(
      HttpRouter.add(
        "POST",
        "/rpc",
        Effect.gen(function* handleRpc() {
          const request = yield* HttpServerRequest.HttpServerRequest;

          const serialization = isSchemaBinaryHeader(request.headers["content-type"])
            ? RpcSerialization.layerSchemaBinary()
            : RpcSerialization.layerJson;

          return yield* rpcEffect.pipe(
            Effect.provideService(
              RpcSerialization.RpcSerialization,
              Context.get(yield* Layer.build(serialization), RpcSerialization.RpcSerialization),
            ),
          );
        }),
      ),
      HttpRouter.add(
        "GET",
        STORE_CATALOG_PATH,
        withServerTiming(listStoreCatalog().pipe(Effect.flatMap(encodeCatalogResponse)), "MISS"),
      ),
      HttpRouter.add(
        "GET",
        "/store/products/:slug",
        withServerTiming(
          Effect.gen(function* handleProduct() {
            const params = yield* HttpRouter.params;
            const slug = params.slug ?? "";

            return yield* encodeProductResponse(slug, yield* getStoreProduct(slug));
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
        ),
      ),
      HttpRouter.add(
        "GET",
        "/store/search",
        withServerTiming(
          Effect.gen(function* handleSearch() {
            const request = yield* HttpServerRequest.HttpServerRequest;
            const query = new URL(request.url, "http://local").searchParams.get("q") ?? "";

            return yield* encodeSearchResponse(yield* searchStoreProducts(query));
          }),
          "MISS",
        ),
      ),
      HttpRouter.add(
        "GET",
        "/pay/:code",
        withServerTiming(paymentLinkRoute(PAYMENT_SECRET), "BYPASS"),
      ),
    );

    return {
      ...HttpRouter.toWebHandler(
        Layer.mergeAll(routes, rpcDeps).pipe(Layer.provide(HttpServer.layerServices)),
      ),
      dispatchLog,
    };
  };

  const makeClientLayer = (
    handler: (request: Request) => Promise<Response>,
    serialization: Layer.Layer<RpcSerialization.RpcSerialization>,
    url: string,
    captured: Array<CapturedExchange>,
  ) =>
    RpcClient.layerProtocolHttp({ url }).pipe(
      Layer.provide([
        serialization,
        Layer.succeed(
          HttpClient.HttpClient,
          HttpClient.make(
            Effect.fn("testHttpClient")(function* send(request, requestUrl) {
              const bodyBytes = yield* Match.valueTags(request.body, {
                Empty: () => Effect.succeed<Uint8Array | undefined>(undefined),
                Uint8Array: ({ body }) => Effect.succeed<Uint8Array | undefined>(body),
                Raw: () => Effect.die("unexpected raw body"),
                FormData: () => Effect.die("unexpected formdata body"),
                Stream: () => Effect.die("unexpected stream body"),
              });

              const response = yield* Effect.tryPromise({
                try: () =>
                  handler(
                    new Request(`http://api.test${requestUrl.pathname}${requestUrl.search}`, {
                      method: request.method,
                      headers: request.headers,
                      body: bodyBytes !== undefined ? new Uint8Array(bodyBytes) : undefined,
                    }),
                  ),
                catch: (cause) => new TestHttpFailure({ reason: String(cause) }),
              }).pipe(Effect.orDie);

              const wireBytes = yield* Effect.tryPromise({
                try: () => response.clone().arrayBuffer(),
                catch: (cause) => new TestHttpFailure({ reason: String(cause) }),
              }).pipe(Effect.orDie);

              captured.push({
                contentType: response.headers.get("content-type"),
                serverTiming: response.headers.get("server-timing"),
                cacheControl: response.headers.get("cache-control"),
                responseBytes: wireBytes.byteLength,
              });

              return HttpClientResponse.fromWeb(request, response);
            }),
          ),
        ),
      ]),
    );

  it("reads through Workers Cache loopback with SchemaBinary, tracks HIT/MISS, and falls back on outage", async () => {
    const catalog = await run(listStoreCatalog());

    const encodedCatalog = await Effect.runPromise(
      Schema.encodeEffect(catalogBinaryCodec)(catalog),
    );

    const purgedTags: Array<ReadonlyArray<string>> = [];
    const requests: Array<{ readonly url: string; readonly accept: string | undefined }> = [];
    let loaderCalls = 0;

    const loopbackHit = makeLoopbackEdgeCache({
      fetch: (req) => {
        requests.push({ url: req.url, accept: req.headers.accept });

        return Effect.succeed({
          status: 200,
          headers: { "content-type": SCHEMA_BINARY_CONTENT_TYPE, "cf-cache-status": "HIT" },
          bytes: encodedCatalog,
        });
      },
      purge: (tags) =>
        Effect.sync(() => {
          purgedTags.push(tags);
        }),
    });

    const loadCatalog = () =>
      Effect.sync(() => {
        loaderCalls += 1;

        return catalog;
      });

    const hitResponse = await Effect.runPromise(
      withServerTiming(
        loopbackHit
          .getCatalog(loadCatalog)
          .pipe(Effect.map((decoded) => HttpServerResponse.jsonUnsafe(decoded))),
        "BYPASS",
      ),
    );

    expect(loaderCalls).toBe(0);
    expect(requests).toEqual([
      { url: `https://api.internal${STORE_CATALOG_PATH}`, accept: SCHEMA_BINARY_CONTENT_TYPE },
    ]);
    expect(hitResponse.headers["server-timing"]).toMatch(/^api;dur=\d+, cache;desc=HIT$/u);

    const loopbackOutage = makeLoopbackEdgeCache({
      fetch: () => Effect.fail(new EdgeCacheUnavailable({ reason: "dev-mode" })),
      purge: () => Effect.void,
    });

    const fallbackResponse = await Effect.runPromise(
      withServerTiming(
        loopbackOutage
          .getCatalog(loadCatalog)
          .pipe(Effect.map((decoded) => HttpServerResponse.jsonUnsafe(decoded))),
        "BYPASS",
      ),
    );

    expect(loaderCalls).toBe(1);
    expect(fallbackResponse.headers["server-timing"]).toMatch(/^api;dur=\d+, cache;desc=MISS$/u);

    await Effect.runPromise(loopbackHit.purgeCatalog(["now-d3-5000-120", "now-d3-5000-120"]));
    expect(purgedTags).toEqual([[CATALOG_CACHE_TAG, productCacheTag("now-d3-5000-120")]]);
  });

  it("negotiates SchemaBinary vs JSON on /rpc with smaller binary payloads and live tag invalidation", async () => {
    const memoryCache = makeMemoryEdgeCache();
    const { handler, dispose, dispatchLog } = makeWebHandler(memoryCache);

    try {
      const clientScope = await Effect.runPromise(Scope.make());

      try {
        const binaryCaptured: Array<CapturedExchange> = [];
        const jsonCaptured: Array<CapturedExchange> = [];

        const openClient = (
          serialization: Layer.Layer<RpcSerialization.RpcSerialization>,
          captured: Array<CapturedExchange>,
        ) =>
          Effect.runPromise(
            RpcClient.make(Api).pipe(
              Effect.provideService(Scope.Scope, clientScope),
              Effect.provide(
                makeClientLayer(handler, serialization, "http://api.test/rpc", captured),
              ),
            ),
          );

        const binaryClient = await openClient(RpcSerialization.layerSchemaBinary(), binaryCaptured);
        const jsonClient = await openClient(RpcSerialization.layerJson, jsonCaptured);

        const firstCatalog = await Effect.runPromise(binaryClient.listStoreCatalog());
        const secondCatalog = await Effect.runPromise(binaryClient.listStoreCatalog());
        const jsonCatalog = await Effect.runPromise(jsonClient.listStoreCatalog());

        const cachedSearch = await Effect.runPromise(
          binaryClient.searchStoreProducts({ query: "Vitamin D-3" }),
        );

        const adminProducts = await Effect.runPromise(binaryClient.listProducts());

        const readDispatches = [...dispatchLog];

        await Effect.runPromise(binaryClient.setPrice({ productId: d3Id, price: 49000 }));
        const afterPriceCatalog = await Effect.runPromise(binaryClient.listStoreCatalog());

        const nonOutboxWriteDispatches = [...dispatchLog];

        await Effect.runPromise(binaryClient.countStock({ productId: d3Id, counted: 9 }));

        const countStockDispatches = [...dispatchLog];

        const afterStockPdp = await Effect.runPromise(
          binaryClient.getStoreProduct({ slug: "now-d3-5000-120" }),
        );

        const placed = await Effect.runPromise(
          binaryClient.placeStoreOrder({
            name: "Бат-Эрдэнэ",
            phone: Phone.make("99112233"),
            fulfillment: "pickup",
            lines: [{ productId: d3Id, quantity: 2 }],
          }),
        );

        const [basket] = await Effect.runPromise(binaryClient.readBasket({ productIds: [d3Id] }));
        expect(basket).toMatchObject({ slug: "now-d3-5000-120", price: 49000, stock: 9 });

        const find = binaryClient.findOrder({ number: "1", phone: Phone.make("99112233") });

        expect(await Effect.runPromise(Effect.flip(find))).toEqual(new TooManyTries());

        await Effect.runPromise(
          binaryClient.recordPayment({
            paymentId: PaymentId.make("01940000-5000-7123-8000-000000000001"),
            orderId: placed.orderId,
            amount: placed.total,
            method: "transfer",
          }),
        );

        const detail = await Effect.runPromise(binaryClient.getOrder({ orderId: placed.orderId }));
        const paidEvent = detail.events.find((event) => event.type === "payment_recorded");
        expect(paidEvent?.data).toMatchObject({ amount: placed.total, method: "transfer" });

        const afterOrderPdp = await Effect.runPromise(
          binaryClient.getStoreProduct({ slug: "now-d3-5000-120" }),
        );

        const payLater = await Effect.runPromise(
          binaryClient.placeOrder({
            source: "messenger_human",
            terms: "cod",
            fulfillment: "pickup",
            deliveryFee: 0,
            lines: [{ productId: d3Id, quantity: 1 }],
          }),
        );

        const purgesBeforeReady = memoryCache.purgeHistory.length;
        await Effect.runPromise(binaryClient.markOrderReadyToPack({ orderId: payLater.orderId }));

        const afterReadyPdp = await Effect.runPromise(
          binaryClient.getStoreProduct({ slug: "now-d3-5000-120" }),
        );

        expect(memoryCache.purgeHistory.length).toBe(purgesBeforeReady + 1);
        expect([secondCatalog, firstCatalog]).toEqual([firstCatalog, jsonCatalog]);
        expect(cachedSearch.length >= 2 && adminProducts.length === 4).toBe(true);
        expect(nonOutboxWriteDispatches.every((dirty) => dirty === false)).toBe(true);
        expect([readDispatches.length, countStockDispatches.at(-1)]).toEqual([5, true]);
        expect(dispatchLog.filter(Boolean).length).toBe(4);
        expect(binaryCaptured[0]?.contentType).toContain(SCHEMA_BINARY_CONTENT_TYPE);
        expect(binaryCaptured[0]?.cacheControl).toBe(NO_STORE_CACHE_CONTROL);
        expect(binaryCaptured[0]?.serverTiming).toMatch(/^api;dur=\d+, cache;desc=MISS$/u);
        expect(binaryCaptured[1]?.serverTiming).toMatch(/^api;dur=\d+, cache;desc=HIT$/u);
        expect(jsonCaptured[0]?.contentType).toContain("application/json");
        expect(jsonCaptured[0]?.serverTiming).toMatch(/^api;dur=\d+, cache;desc=HIT$/u);
        expect(binaryCaptured[0]?.responseBytes).toBeLessThan(jsonCaptured[0]?.responseBytes ?? 0);
        expect(binaryCaptured[3]?.serverTiming).toMatch(/^api;dur=\d+, cache;desc=BYPASS$/u);

        expect(afterPriceCatalog.products.find((p) => p.id === d3Id)?.price).toBe(49000);
        expect(
          [afterStockPdp, afterOrderPdp, afterReadyPdp].map((pdp) =>
            Match.valueTags(pdp, { Product: ({ product }) => product.stock, Redirect: () => -1 }),
          ),
        ).toEqual([9, 7, 6]);
        expect(memoryCache.purgeHistory.length >= 3 && memoryCache.hits() >= 2).toBe(true);
      } finally {
        await Effect.runPromise(Scope.close(clientScope, Exit.void));
      }
    } finally {
      await dispose();
    }
  });

  it("emits Workers Cache headers, Vary, Cache-Tag, and Server-Timing on public GET routes and private no-store on /pay/:code", async () => {
    const memoryCache = makeMemoryEdgeCache();
    const { handler, dispose } = makeWebHandler(memoryCache);

    try {
      const get = (path: string, accept?: string) =>
        handler(
          new Request(`http://api.test${path}`, accept ? { headers: { accept } } : undefined),
        );

      const jsonCatalogRes = await get(STORE_CATALOG_PATH, "application/json");
      expect(jsonCatalogRes.status).toBe(200);
      expect(jsonCatalogRes.headers.get("cache-control")).toBe(CATALOG_CACHE_CONTROL);
      expect(jsonCatalogRes.headers.get("cache-tag")).toBe(CATALOG_CACHE_TAG);
      expect(jsonCatalogRes.headers.get("vary")).toBe("Accept");
      expect(jsonCatalogRes.headers.get("server-timing")).toMatch(
        /^api;dur=\d+, cache;desc=MISS$/u,
      );
      const jsonBytes = (await jsonCatalogRes.arrayBuffer()).byteLength;

      const binaryCatalogRes = await get(STORE_CATALOG_PATH, SCHEMA_BINARY_CONTENT_TYPE);
      expect(binaryCatalogRes.status).toBe(200);
      expect(binaryCatalogRes.headers.get("content-type")).toContain(SCHEMA_BINARY_CONTENT_TYPE);
      const binaryBuffer = new Uint8Array(await binaryCatalogRes.arrayBuffer());
      expect(binaryBuffer.byteLength).toBeLessThan(jsonBytes);
      expect(
        (await Effect.runPromise(Schema.decodeEffect(catalogBinaryCodec)(binaryBuffer))).products
          .length,
      ).toBe(4);

      const productRes = await get("/store/products/now-d3-5000-120", "application/json");
      expect(productRes.headers.get("cache-tag")).toBe(
        `${CATALOG_CACHE_TAG},${productCacheTag("now-d3-5000-120")}`,
      );

      const searchRes = await get("/store/search?q=Omega", "application/json");
      expect(searchRes.headers.get("cache-tag")).toBe(`${CATALOG_CACHE_TAG},${SEARCH_CACHE_TAG}`);

      const missingPayRes = await get("/pay/nonexistent-code");
      expect(missingPayRes.status).toBe(404);
      expect(missingPayRes.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_CACHE_CONTROL);

      const placed = await run(
        placeStoreOrder(
          {
            name: "Сарнай",
            phone: Phone.make("88112233"),
            fulfillment: "pickup",
            lines: [{ productId: magId, quantity: 1 }],
          },
          PAYMENT_SECRET,
        ),
      );

      const foundPayRes = await get(`/pay/${placed.paymentCode}`);
      expect(foundPayRes.status).toBe(200);
      expect(foundPayRes.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_CACHE_CONTROL);
      expect(foundPayRes.headers.get("server-timing")).toMatch(/^api;dur=\d+, cache;desc=BYPASS$/u);
    } finally {
      await dispose();
    }
  });

  it("serves immutable R2 images with ETag, Cache-Tag, and 304 Not Modified", async () => {
    const sampleBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    const etag = '"r2-etag-d3-120"';

    const bucket = {
      get: (key: string) =>
        Effect.succeed(
          key === "products/d3-120.jpg"
            ? {
                httpEtag: etag,
                httpMetadata: { contentType: "image/jpeg" },
                bytes: () => Effect.succeed(sampleBytes),
              }
            : null,
        ),
    };

    const imageRoutes = HttpRouter.add(
      "GET",
      "/img/*",
      withServerTiming(servePhoto(bucket as never), "MISS"),
    );

    const { handler, dispose } = HttpRouter.toWebHandler(
      Layer.mergeAll(imageRoutes, Layer.succeed(RuntimeContext, {} as never)).pipe(
        Layer.provide(HttpServer.layerServices),
      ),
    );

    const okUrl = "http://api.test/img/products/d3-120.jpg";

    try {
      const okRes = await handler(new Request(okUrl));
      expect(okRes.status).toBe(200);
      expect(okRes.headers.get("cache-control")).toBe(IMAGE_CACHE_CONTROL);
      expect(okRes.headers.get("x-content-type-options")).toBe("nosniff");
      expect(okRes.headers.get("etag")).toBe(etag);
      expect(okRes.headers.get("cache-tag")).toBe(
        `${IMAGES_CACHE_TAG},${imageCacheTag("products/d3-120.jpg")}`,
      );
      expect(new Uint8Array(await okRes.arrayBuffer())).toEqual(sampleBytes);

      const notModRes = await handler(new Request(okUrl, { headers: { "if-none-match": etag } }));
      expect(notModRes.status).toBe(304);
      expect(notModRes.headers.get("cache-control")).toBe(IMAGE_CACHE_CONTROL);

      const missRes = await handler(new Request("http://api.test/img/products/missing.jpg"));
      expect(missRes.status).toBe(404);
      expect(missRes.headers.get("cache-control")).toBe(NO_STORE_CACHE_CONTROL);
    } finally {
      await dispose();
    }
  });

  it("computes accurate sold30, twins, and slug redirects after SQL query optimization", async () => {
    await insertOrder(
      { status: "shipped", createdAt: utcDate(FIXED_ISO) },
      { productId: d3Id, quantity: 4, unitPrice: 45_000 },
      { productId: d3LargeId, quantity: 2, unitPrice: 78_000 },
    );

    const catalog = await run(listStoreCatalog(), FIXED_ISO);
    expect(catalog.products.find((p) => p.id === d3Id)?.sold30).toBe(4);

    const detail = await run(getStoreProduct("now-d3-5000-120"), FIXED_ISO);
    expect(
      Match.valueTags(detail, {
        Product: ({ product, twins }) => ({
          sold30: product.sold30,
          twinSlugs: twins.map((twin) => twin.slug),
          twinSold30: twins.map((twin) => twin.sold30),
        }),
        Redirect: () => ({
          sold30: -1,
          twinSlugs: [] as Array<string>,
          twinSold30: [] as Array<number>,
        }),
      }),
    ).toEqual({ sold30: 4, twinSlugs: ["now-d3-5000-240"], twinSold30: [2] });

    const redirect = await run(getStoreProduct("old-now-d3-slug"));
    expect(
      Match.valueTags(redirect, { Product: () => null, Redirect: ({ targetSlug }) => targetSlug }),
    ).toBe("now-d3-5000-120");
  });
});
