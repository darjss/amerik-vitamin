import { Api, StoreProductNotFound } from "@amerik/contracts";
import { Database } from "@amerik/db";
import * as Alchemy from "alchemy";
import * as Output from "alchemy/Output";
import { RuntimeContext } from "alchemy";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import { HttpRouter, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as RpcServer from "effect/rpc/RpcServer";

import { Postgres } from "../infra/database";
import { apiDevPort, apiDomain, apiOrigin } from "../infra/domain";
import { ProductImages } from "../infra/images";
import { AuthenticatedLive, authRoute, authSettings } from "./auth";
import { Drafts, ProductDraftWorkflow, servePhoto } from "./drafts";
import {
  cloudflareEdgeCacheLayer,
  encodeCatalogResponse,
  encodeProductResponse,
  encodeSearchResponse,
  isSchemaBinaryHeader,
  NO_STORE_CACHE_CONTROL,
  purgeCatalogCache,
  STORE_CATALOG_PATH,
  withServerTiming,
} from "./edge-cache";
import { pingDatabase } from "./health";
import { checkIphoneHeartbeat, khanHeartbeatRoute, khanSmsRoute } from "./khan-sms";
import { legacyMirrorEnabled, runLegacyOrderMirror } from "./legacy-mirror";
import { dispatchOutbox, telegramConfig, telegramLayer } from "./outbox";
import { paymentLinkRoute } from "./payment-links";
import { qpayCallback, qpayConfig, qpayLayer, sweepQPayInvoices } from "./qpay";
import { ApiHandlers, domainServices, HideDefectsLive } from "./rpc";
import { getStoreProduct, listStoreCatalog, searchStoreProducts } from "./storefront";
import { tuConfig, tuLayer, tuWebhookRoute } from "./tu-delivery";
import { ApiWorker } from "./worker";

const managedSecret = (envKey: string, randomKey: string) =>
  Config.Redacted(envKey).pipe(
    Config.option,
    Effect.orDie,
    Effect.flatMap(
      Option.match({
        onSome: (secret) => Effect.succeed(Output.asOutput(secret)),
        onNone: () => Alchemy.makeRandom(randomKey),
      }),
    ),
  );

const runtimeSecret = (envKey: string) =>
  globalThis.__ALCHEMY_RUNTIME__ ? Config.Redacted(envKey) : Effect.succeed(Redacted.make(""));

export default ApiWorker.make(
  Effect.gen(function* props() {
    const domain = yield* apiDomain;
    const paymentLinkSecret = yield* managedSecret("PAYMENT_LINK_SECRET", "PaymentLinkSecret");
    const khanSmsSecret = yield* managedSecret("KHAN_SMS_SECRET", "KhanSmsSecret");
    const tuWebhookSecret = yield* managedSecret("TU_WEBHOOK_SECRET", "TuWebhookSecret");

    return {
      compatibility: { date: "2026-09-08", flags: ["nodejs_compat"] },
      dev: { port: apiDevPort, strictPort: true },
      domain,
      env: {
        PAYMENT_LINK_SECRET: paymentLinkSecret,
        KHAN_SMS_SECRET: khanSmsSecret,
        TU_WEBHOOK_SECRET: tuWebhookSecret,
      },
      main: import.meta.url,
    };
  }),
  Effect.gen(function* impl() {
    const workerCache = yield* Cloudflare.cache();
    const workerContext = yield* Cloudflare.WorkerExecutionContext;
    const hyperdrive = yield* Cloudflare.Hyperdrive.Connect(yield* Postgres);
    const auth = yield* authSettings;
    const bucket = yield* Cloudflare.R2.ReadWriteBucket(yield* ProductImages);

    const runtime = Layer.succeed(RuntimeContext, yield* Cloudflare.Worker);
    const edgeCache = cloudflareEdgeCacheLayer(workerCache, workerContext, runtime);

    const database = Layer.unwrap(Effect.map(hyperdrive.connectionString, Database.fromUrl)).pipe(
      Layer.provide(runtime),
      Layer.orDie,
    );

    const drafts = Layer.merge(
      Layer.succeed(Drafts, { workflow: yield* ProductDraftWorkflow, bucket }),
      runtime,
    );

    const khanSmsSecret = yield* runtimeSecret("KHAN_SMS_SECRET");
    const tu = yield* tuConfig;
    const tuWebhookSecret = yield* runtimeSecret("TU_WEBHOOK_SECRET");
    const paymentSecret = yield* runtimeSecret("PAYMENT_LINK_SECRET");
    const mirror = yield* legacyMirrorEnabled;

    const services = Layer.mergeAll(
      database,
      qpayLayer(yield* qpayConfig, `${yield* apiOrigin}/qpay/callback`),
      telegramLayer(yield* telegramConfig),
      tuLayer(tu),
    );

    const logFailure = (job: string) =>
      Effect.catchCause((cause) => Effect.logError(`${job} failed`, cause));

    const dispatch = Effect.scoped(dispatchOutbox()).pipe(
      Effect.provide(services),
      logFailure("outbox dispatch"),
    );

    yield* Cloudflare.Workers.cron("*/5 * * * *", () =>
      Effect.all(
        [
          sweepQPayInvoices().pipe(Effect.provide(services), logFailure("qpay sweep")),
          checkIphoneHeartbeat().pipe(Effect.provide(services), logFailure("iphone heartbeat")),
          dispatch,
        ],
        { discard: true },
      ),
    );

    yield* Cloudflare.Workers.cron("*/2 * * * *", () =>
      runLegacyOrderMirror().pipe(
        Effect.when(Effect.succeed(mirror)),
        Effect.asVoid,
        Effect.provide(database),
        logFailure("legacy mirror"),
      ),
    );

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

    const rpcBaseLayer = Layer.mergeAll(ApiHandlers, AuthenticatedLive(auth), HideDefectsLive).pipe(
      Layer.provide(domainServices(paymentSecret)),
      Layer.provide(Layer.mergeAll(services, drafts, edgeCache)),
    );

    const runRpc = (serialization: Layer.Layer<RpcSerialization.RpcSerialization>) =>
      withServerTiming(
        Effect.addFinalizer(() => dispatch).pipe(
          Effect.andThen(Effect.flatten(RpcServer.toHttpEffect(Api))),
          Effect.map(HttpServerResponse.setHeader("cache-control", NO_STORE_CACHE_CONTROL)),
          Effect.provide(Layer.merge(rpcBaseLayer, serialization)),
        ),
        "BYPASS",
      );

    const negotiatedRpc = Effect.gen(function* handleRpc() {
      const request = yield* HttpServerRequest.HttpServerRequest;

      return yield* isSchemaBinaryHeader(request.headers["content-type"])
        ? runRpc(RpcSerialization.layerSchemaBinary())
        : runRpc(RpcSerialization.layerJson);
    });

    const storeCatalogRoute = withServerTiming(
      listStoreCatalog().pipe(Effect.flatMap(encodeCatalogResponse), Effect.provide(database)),
      "MISS",
    );

    const storeProductRoute = withServerTiming(
      Effect.gen(function* handleProduct() {
        const params = yield* HttpRouter.params;
        const rawSlug = params.slug ?? "";

        const slug = yield* Effect.try({
          try: () => decodeURIComponent(rawSlug),
          catch: () => new StoreProductNotFound({ slug: rawSlug }),
        });

        const detail = yield* getStoreProduct(slug);

        return yield* encodeProductResponse(slug, detail);
      }).pipe(
        Effect.catchTag("StoreProductNotFound", ({ slug }) =>
          Effect.succeed(
            HttpServerResponse.jsonUnsafe(
              { ok: false, error: "not_found", slug },
              { status: 404, headers: { "cache-control": NO_STORE_CACHE_CONTROL } },
            ),
          ),
        ),
        Effect.provide(database),
      ),
      "MISS",
    );

    const storeSearchRoute = withServerTiming(
      Effect.gen(function* handleSearch() {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const query = new URL(request.url, "http://local").searchParams.get("q") ?? "";
        const results = yield* searchStoreProducts(query);

        return yield* encodeSearchResponse(results);
      }).pipe(Effect.provide(database)),
      "MISS",
    );

    const routes = Layer.mergeAll(
      HttpRouter.add("POST", "/rpc", negotiatedRpc),
      HttpRouter.add("POST", "/rpc/binary", runRpc(RpcSerialization.layerSchemaBinary())),
      HttpRouter.add("GET", STORE_CATALOG_PATH, storeCatalogRoute),
      HttpRouter.add("GET", "/store/products/:slug", storeProductRoute),
      HttpRouter.add("GET", "/store/search", storeSearchRoute),
      HttpRouter.add(
        "POST",
        "/webhooks/tu",
        Effect.addFinalizer(() => dispatch).pipe(
          Effect.andThen(tuWebhookRoute(tuWebhookSecret)),
          Effect.provide(database),
        ),
      ),
      HttpRouter.add(
        "GET",
        "/img/*",
        withServerTiming(servePhoto(bucket).pipe(Effect.provide(runtime)), "MISS"),
      ),
      HttpRouter.add("*", "/api/auth/*", authRoute(auth).pipe(Effect.provide(database))),
      HttpRouter.add("GET", "/health", health.pipe(Effect.provide(database))),
      HttpRouter.add(
        "POST",
        "/khan-sms",
        Effect.addFinalizer(() => dispatch).pipe(
          Effect.andThen(khanSmsRoute(khanSmsSecret)),
          Effect.tap(() => purgeCatalogCache()),
          Effect.provide(Layer.merge(services, edgeCache)),
        ),
      ),
      HttpRouter.add(
        "POST",
        "/khan-sms/heartbeat",
        khanHeartbeatRoute(khanSmsSecret).pipe(Effect.provide(services)),
      ),
      HttpRouter.add(
        "GET",
        "/pay/:code",
        withServerTiming(paymentLinkRoute(paymentSecret).pipe(Effect.provide(services)), "BYPASS"),
      ),
      HttpRouter.add(
        "*",
        "/qpay/callback",
        Effect.addFinalizer(() => dispatch).pipe(
          Effect.andThen(qpayCallback),
          Effect.map(HttpServerResponse.setHeader("cache-control", NO_STORE_CACHE_CONTROL)),
          Effect.tap(() => purgeCatalogCache()),
          Effect.provide(Layer.merge(services, edgeCache)),
        ),
      ),
    );

    return {
      fetch: yield* routes.pipe(Layer.provide(HttpServer.layerServices), HttpRouter.toHttpEffect),
    };
  }).pipe(
    Effect.provide(
      Layer.mergeAll(
        Cloudflare.Hyperdrive.ConnectBinding,
        Cloudflare.Workers.CronEventSourceLive,
        Cloudflare.R2.ReadWriteBucketBinding,
      ),
    ),
  ),
);
