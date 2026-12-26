import { Api } from "@amerik/contracts";
import { Database } from "@amerik/db";
import { enqueueDailyDigest } from "@amerik/ops";
import * as Cloudflare from "@alchemy.run/cloudflare";
import { RuntimeContext } from "alchemy";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Ref from "effect/Ref";
import { HttpRouter, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as RpcServer from "effect/rpc/RpcServer";

import { managedSecret, storeCachePurgeSecret, storePublicUrl } from "../infra/cache-purge";
import { Postgres } from "../infra/database";
import { apiDevPort, apiDomain, apiOrigin } from "../infra/domain";
import { imageOrigin, ProductImages } from "../infra/images";
import {
  cloudflareEdgeCacheLayer,
  isSchemaBinaryHeader,
  NO_STORE_CACHE_CONTROL,
  purgeCatalogCache,
  withServerTiming,
} from "./http/edge-cache";
import { apiRoutes } from "./http/routes";
import { smsLinkTo } from "./http/payment-links";
import {
  ApiHandlers,
  domainServices,
  FindOrderLimit,
  HideDefectsLive,
  OutboxDirty,
} from "./http/rpc";
import { stockMovedRecently } from "./domain/stock";
import { learnSearchWords, searchWordsEnabled } from "./domain/search-words";
import { cancelExpiredPrepayOrders, remindAbandonedCheckouts } from "./domain/unpaid-orders";
import { AuthenticatedLive, authSettings } from "./providers/auth";
import { Drafts, ProductDraftWorkflow } from "./providers/drafts";
import { checkIphoneHeartbeat } from "./providers/khan-sms";
import { Model, modelConfig } from "./providers/model";
import { legacyMirrorEnabled, runLegacyOrderMirror } from "./providers/legacy-mirror";
import {
  dispatchOutbox,
  metaCapiConfig,
  metaCapiLayer,
  telegramConfig,
  telegramLayer,
  wesendConfig,
  wesendLayer,
} from "./providers/outbox";
import { qpayConfig, qpayLayer, sweepQPayInvoices } from "./providers/qpay";
import { tuConfig, tuLayer } from "./providers/tu-delivery";
import { ApiWorker } from "./worker";

const runtimeSecret = (envKey: string) =>
  globalThis.__ALCHEMY_RUNTIME__ ? Config.Redacted(envKey) : Effect.succeed(Redacted.make(""));

const runtimeString = (envKey: string) =>
  globalThis.__ALCHEMY_RUNTIME__
    ? Config.String(envKey).pipe(Config.withDefault(""))
    : Effect.succeed("");

export default ApiWorker.make(
  Effect.gen(function* props() {
    const domain = yield* apiDomain;
    const paymentLinkSecret = yield* managedSecret("PAYMENT_LINK_SECRET", "PaymentLinkSecret");
    const khanSmsSecret = yield* managedSecret("KHAN_SMS_SECRET", "KhanSmsSecret");
    const tuWebhookSecret = yield* managedSecret("TU_WEBHOOK_SECRET", "TuWebhookSecret");
    const purgeSecret = yield* storeCachePurgeSecret;
    const storeUrl = yield* storePublicUrl;

    return {
      compatibility: { date: "2026-09-08", flags: ["nodejs_compat"] },
      dev: { port: apiDevPort, strictPort: true },
      domain,
      observability: {
        enabled: true,
        logs: { enabled: true, invocationLogs: true },
        traces: { enabled: true },
      },
      placement: { region: "aws:ap-southeast-1" },
      env: {
        PAYMENT_LINK_SECRET: paymentLinkSecret,
        KHAN_SMS_SECRET: khanSmsSecret,
        TU_WEBHOOK_SECRET: tuWebhookSecret,
        STORE_CACHE_PURGE_SECRET: purgeSecret,
        STORE_PUBLIC_URL: storeUrl,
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

    const storeUrl = yield* runtimeString("STORE_PUBLIC_URL");

    const edgeCache = cloudflareEdgeCacheLayer(workerCache, workerContext, runtime, {
      publicUrl: storeUrl,
      secret: yield* runtimeSecret("STORE_CACHE_PURGE_SECRET"),
    });

    const database = Layer.unwrap(Effect.map(hyperdrive.connectionString, Database.fromUrl)).pipe(
      Layer.provide(runtime),
      Layer.orDie,
    );

    const drafts = Layer.merge(
      Layer.succeed(Drafts, {
        workflow: yield* ProductDraftWorkflow,
        bucket,
        origin: yield* imageOrigin,
      }),
      runtime,
    );

    const orderTries = yield* Cloudflare.RateLimit("ORDER_TRIES", {
      namespaceId: 743501,
      simple: { limit: 5, period: 60 },
    });

    const callerTries = yield* Cloudflare.RateLimit("CALLER_TRIES", {
      namespaceId: 743502,
      simple: { limit: 20, period: 60 },
    });

    const withinLimit = (limiter: typeof orderTries, key: string) =>
      limiter.limit({ key }).pipe(
        Effect.map(({ success }) => success),
        Effect.catchTag("RateLimitError", ({ message }) =>
          Effect.as(Effect.logError("find order limit unavailable", { message }), true),
        ),
        Effect.provide(runtime),
      );

    const findOrderLimit = Layer.succeed(FindOrderLimit, {
      allows: ({ number, phone }, caller) =>
        Effect.map(
          Effect.all(
            [
              withinLimit(orderTries, `number:${number.toUpperCase().replace(/^0+(?=\d+$)/u, "")}`),
              withinLimit(orderTries, `phone:${phone}`),
              ...Option.toArray(caller).map((ip) => withinLimit(callerTries, ip)),
            ],
            { concurrency: "unbounded" },
          ),
          (answers) => answers.every(Boolean),
        ),
    });

    const khanSmsSecret = yield* runtimeSecret("KHAN_SMS_SECRET");
    const tu = yield* tuConfig;
    const tuWebhookSecret = yield* runtimeSecret("TU_WEBHOOK_SECRET");
    const paymentSecret = yield* runtimeSecret("PAYMENT_LINK_SECRET");
    const mirror = yield* legacyMirrorEnabled;
    const learnsSearchWords = yield* searchWordsEnabled;
    const model = Model.layer(yield* modelConfig);

    const qpay = qpayLayer(yield* qpayConfig, `${yield* apiOrigin}/qpay/callback`);

    const externalServices = Layer.succeedContext(
      yield* Layer.build(
        Layer.mergeAll(
          telegramLayer(yield* telegramConfig),
          wesendLayer(yield* wesendConfig),
          metaCapiLayer(yield* metaCapiConfig),
          tuLayer(tu),
        ),
      ),
    );

    const services = Layer.mergeAll(database, externalServices, qpay);

    const draftsLayer = Layer.succeedContext(yield* Layer.build(drafts));

    const jsonSerialization = Layer.succeedContext(yield* Layer.build(RpcSerialization.layerJson));

    const binarySerialization = Layer.succeedContext(
      yield* Layer.build(RpcSerialization.layerSchemaBinary()),
    );

    const logFailure = (job: string) =>
      Effect.catchCause((cause) => Effect.logError(`${job} failed`, cause));

    const dispatch = Effect.scoped(dispatchOutbox(smsLinkTo(storeUrl, paymentSecret))).pipe(
      Effect.provide(services),
      logFailure("outbox dispatch"),
    );

    const refreshShelves = purgeCatalogCache().pipe(
      Effect.when(stockMovedRecently()),
      Effect.asVoid,
      Effect.provide(Layer.merge(services, edgeCache)),
      logFailure("shelf refresh"),
    );

    yield* Cloudflare.Workers.cron("*/5 * * * *", () =>
      Effect.all(
        [
          sweepQPayInvoices().pipe(Effect.provide(services), logFailure("qpay sweep")),
          checkIphoneHeartbeat().pipe(Effect.provide(services), logFailure("iphone heartbeat")),
          remindAbandonedCheckouts(storeUrl, paymentSecret).pipe(
            Effect.provide(services),
            logFailure("abandoned checkout reminder"),
          ),
          cancelExpiredPrepayOrders().pipe(
            Effect.provide(services),
            logFailure("expired prepay auto-cancel"),
          ),
        ],
        { discard: true },
      ).pipe(Effect.andThen(refreshShelves), Effect.andThen(dispatch)),
    );

    yield* Cloudflare.Workers.cron("0 0 * * *", () =>
      enqueueDailyDigest().pipe(
        Effect.provide(services),
        logFailure("daily digest"),
        Effect.andThen(dispatch),
      ),
    );

    yield* Cloudflare.Workers.cron("0 1 * * MON", () =>
      learnSearchWords().pipe(
        Effect.tap(() => purgeCatalogCache()),
        Effect.when(Effect.succeed(learnsSearchWords)),
        Effect.asVoid,
        Effect.provide(Layer.mergeAll(services, model, edgeCache)),
        logFailure("weekly search words"),
        Effect.andThen(dispatch),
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

    const rpcBaseLayer = Layer.mergeAll(ApiHandlers, AuthenticatedLive(auth), HideDefectsLive).pipe(
      Layer.provide([domainServices(paymentSecret), findOrderLimit]),
      Layer.provide(draftsLayer),
    );

    const runRpc = (serialization: Layer.Layer<RpcSerialization.RpcSerialization>) =>
      withServerTiming(
        Effect.gen(function* serveRpc() {
          const dirty = yield* Ref.make(false);

          yield* Effect.addFinalizer(() =>
            Effect.flatMap(Ref.get(dirty), (needsDispatch) =>
              needsDispatch ? dispatch : Effect.void,
            ),
          );

          return yield* Effect.flatten(RpcServer.toHttpEffect(Api)).pipe(
            Effect.map(HttpServerResponse.setHeader("cache-control", NO_STORE_CACHE_CONTROL)),
            Effect.provideService(OutboxDirty, dirty),
            Effect.provide(Layer.merge(rpcBaseLayer, serialization)),
          );
        }),
        "BYPASS",
      );

    const negotiatedRpc = Effect.gen(function* handleRpc() {
      const request = yield* HttpServerRequest.HttpServerRequest;

      return yield* isSchemaBinaryHeader(request.headers["content-type"])
        ? runRpc(binarySerialization)
        : runRpc(jsonSerialization);
    });

    const routes = Layer.mergeAll(
      HttpRouter.add("POST", "/rpc", negotiatedRpc),
      HttpRouter.add("POST", "/rpc/binary", runRpc(binarySerialization)),
      apiRoutes({ auth, bucket, dispatch, khanSmsSecret, paymentSecret, tuWebhookSecret }),
    );

    const fetch = (yield* routes.pipe(
      Layer.provide(HttpServer.layerServices),
      HttpRouter.toHttpEffect,
      Effect.provideService(HttpRouter.RouterConfig, { maxParamLength: 500 }),
    )).pipe(Effect.provide(Layer.mergeAll(services, edgeCache, runtime)));

    return { fetch };
  }).pipe(
    Effect.provide(
      Layer.mergeAll(
        Cloudflare.Hyperdrive.ConnectBinding,
        Cloudflare.Workers.CronEventSourceLive,
        Cloudflare.R2.ReadWriteBucketBinding,
        Cloudflare.Workers.RateLimitBinding,
      ),
    ),
  ),
);
