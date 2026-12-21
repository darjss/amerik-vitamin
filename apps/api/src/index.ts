import { Api } from "@amerik/contracts";
import { Database } from "@amerik/db";
import { RuntimeContext } from "alchemy";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { HttpRouter, HttpServer, HttpServerResponse } from "effect/http";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as RpcServer from "effect/rpc/RpcServer";

import { Postgres } from "../infra/database";
import { apiDevPort, apiDomain, apiOrigin } from "../infra/domain";
import { ProductImages } from "../infra/images";
import { AuthenticatedLive, authRoute, authSettings } from "./auth";
import { Drafts, ProductDraftWorkflow, servePhoto } from "./drafts";
import { pingDatabase } from "./health";
import { checkIphoneHeartbeat, khanHeartbeatRoute, khanSmsConfig, khanSmsRoute } from "./khan-sms";
import { dispatchOutbox, MetaCapiSink, Telegram, telegramConfig, WeSendSink } from "./outbox";
import { paymentLinkRoute } from "./payment-links";
import { QPay, qpayCallback, qpayConfig, sweepQPayInvoices } from "./qpay";
import { ApiHandlers, HideDefectsLive } from "./rpc";
import { ApiWorker } from "./worker";

export default ApiWorker.make(
  apiDomain.pipe(
    Effect.map((domain) => ({
      compatibility: { date: "2026-09-08", flags: ["nodejs_compat"] },
      dev: { port: apiDevPort, strictPort: true },
      domain,
      main: import.meta.url,
    })),
  ),
  Effect.gen(function* impl() {
    // This effect also runs at deploy time, when no binding exists. The
    // Drizzle handle connects on the first query and closes with the request.
    const hyperdrive = yield* Cloudflare.Hyperdrive.Connect(yield* Postgres);
    const auth = yield* authSettings;
    const bucket = yield* Cloudflare.R2.ReadWriteBucket(yield* ProductImages);
    // Bucket calls resolve their binding through the runtime the Worker started with.
    const runtime = Layer.succeed(RuntimeContext, yield* Cloudflare.Worker);

    const database = Layer.unwrap(Effect.map(hyperdrive.connectionString, Database.fromUrl)).pipe(
      Layer.provide(runtime),
      Layer.orDie,
    );

    const drafts = Layer.merge(
      Layer.succeed(Drafts, { workflow: yield* ProductDraftWorkflow, bucket }),
      runtime,
    );

    // Config read here is bound to the Worker as a secret at deploy time.
    // The QPay and Telegram layers are built per request or cron run, so a
    // QPay token never outlives one.
    const khanSms = yield* khanSmsConfig;

    const services = Layer.mergeAll(
      database,
      QPay.layer(yield* qpayConfig, `${yield* apiOrigin}/qpay/callback`),
      Telegram.layer(yield* telegramConfig),
      MetaCapiSink.noopLayer,
      WeSendSink.noopLayer,
    );

    const logFailure = (job: string) =>
      Effect.catchCause((cause) => Effect.logError(`${job} failed`, cause));

    // Its own scope, so the run opens its own connection instead of reusing
    // one the request is about to close.
    const dispatch = Effect.scoped(dispatchOutbox()).pipe(
      Effect.provide(services),
      logFailure("outbox dispatch"),
    );

    // vit-store's cadence. Each job logs its own failure, so one never stops
    // the next, and the dispatcher sends what the first jobs queued.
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

    const health = pingDatabase.pipe(
      Effect.as(HttpServerResponse.jsonUnsafe({ ok: true })),
      Effect.catchTag("DatabaseUnavailable", () =>
        Effect.succeed(HttpServerResponse.jsonUnsafe({ ok: false }, { status: 503 })),
      ),
    );

    const routes = Layer.mergeAll(
      HttpRouter.add(
        "POST",
        "/rpc",
        Effect.flatten(RpcServer.toHttpEffect(Api)).pipe(
          Effect.provide(
            Layer.mergeAll(
              ApiHandlers,
              AuthenticatedLive(auth),
              HideDefectsLive,
              RpcSerialization.layerJson,
            ).pipe(Layer.provide(Layer.merge(database, drafts))),
          ),
        ),
      ),
      // Dev photo URLs are `/img/<key>` paths (infra/images.ts); production
      // serves the bucket on its own domain and never comes here.
      HttpRouter.add("GET", "/img/*", servePhoto(bucket).pipe(Effect.provide(runtime))),
      HttpRouter.add("*", "/api/auth/*", authRoute(auth).pipe(Effect.provide(database))),
      HttpRouter.add("GET", "/health", health.pipe(Effect.provide(database))),
      HttpRouter.add(
        "POST",
        "/khan-sms",
        Effect.addFinalizer(() => dispatch).pipe(
          Effect.andThen(khanSmsRoute(khanSms.secret)),
          Effect.provide(services),
        ),
      ),
      HttpRouter.add(
        "POST",
        "/khan-sms/heartbeat",
        khanHeartbeatRoute(khanSms.secret).pipe(Effect.provide(services)),
      ),
      HttpRouter.add("GET", "/pay/:code", paymentLinkRoute.pipe(Effect.provide(services))),
      // A paid order queues an outbox row. The request scope closes through
      // waitUntil after the response is sent, so the row goes out then.
      HttpRouter.add(
        "*",
        "/qpay/callback",
        Effect.addFinalizer(() => dispatch).pipe(
          Effect.andThen(qpayCallback),
          Effect.provide(services),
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
