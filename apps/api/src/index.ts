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
import { dispatchOutbox, telegramLayer, telegramConfig } from "./outbox";
import { paymentLinkRoute } from "./payment-links";
import { qpayLayer, qpayCallback, qpayConfig, sweepQPayInvoices } from "./qpay";
import { ApiHandlers, HideDefectsLive, domainServices } from "./rpc";
import * as Config from "effect/Config";
import { tuConfig, tuLayer, tuWebhookRoute } from "./tu-delivery";
import { legacyMirrorEnabled, runLegacyOrderMirror } from "./legacy-mirror";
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
    const hyperdrive = yield* Cloudflare.Hyperdrive.Connect(yield* Postgres);
    const auth = yield* authSettings;
    const bucket = yield* Cloudflare.R2.ReadWriteBucket(yield* ProductImages);

    const runtime = Layer.succeed(RuntimeContext, yield* Cloudflare.Worker);

    const database = Layer.unwrap(Effect.map(hyperdrive.connectionString, Database.fromUrl)).pipe(
      Layer.provide(runtime),
      Layer.orDie,
    );

    const drafts = Layer.merge(
      Layer.succeed(Drafts, { workflow: yield* ProductDraftWorkflow, bucket }),
      runtime,
    );

    const khanSms = yield* khanSmsConfig;

    const tu = yield* tuConfig;
    const paymentSecret = yield* Config.Redacted("PAYMENT_LINK_SECRET");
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
        Effect.addFinalizer(() => dispatch).pipe(
          Effect.andThen(Effect.flatten(RpcServer.toHttpEffect(Api))),
          Effect.provide(
            Layer.mergeAll(
              ApiHandlers,
              AuthenticatedLive(auth),
              HideDefectsLive,
              RpcSerialization.layerJson,
            ).pipe(
              Layer.provide(domainServices(paymentSecret)),
              Layer.provide(Layer.merge(services, drafts)),
            ),
          ),
        ),
      ),

      HttpRouter.add(
        "POST",
        "/webhooks/tu",
        Effect.addFinalizer(() => dispatch).pipe(
          Effect.andThen(tuWebhookRoute(tu.webhookSecret)),
          Effect.provide(database),
        ),
      ),
      HttpRouter.add("GET", `/img/${"*"}`, servePhoto(bucket).pipe(Effect.provide(runtime))),
      HttpRouter.add("*", `/api/auth/${"*"}`, authRoute(auth).pipe(Effect.provide(database))),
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
      HttpRouter.add(
        "GET",
        "/pay/:code",
        paymentLinkRoute(paymentSecret).pipe(Effect.provide(services)),
      ),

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
