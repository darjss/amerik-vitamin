import { existsSync } from "node:fs";

import * as Alchemy from "alchemy";
import { AlchemyContext } from "alchemy/AlchemyContext";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Command from "alchemy/Command";
import * as Docker from "@alchemy.run/docker";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";

import ApiWorkerLive from "../apps/api/src/index";
import {
  deployStage,
  devStorePort,
  devWebPort,
  productionHost,
  storeBetaHost,
} from "../apps/api/infra/stage";
import { storeCachePurgeSecret } from "../apps/api/infra/cache-purge";
import { localDatabase } from "../apps/api/infra/database";
import { apiHostname } from "../apps/api/infra/domain";
import { ProductImages } from "../apps/api/infra/images";
import { ApiWorker } from "../apps/api/src/worker";

const envFile = new URL("../.env", import.meta.url);

const _loadEnv = existsSync(envFile) ? process.loadEnvFile(envFile) : undefined;

const webRoot = new URL("../apps/web", import.meta.url).pathname;

const storeRoot = new URL("../apps/store", import.meta.url).pathname;

const postgresPassword = (password: Redacted.Redacted<string>) => ({
  POSTGRES_PASSWORD: Redacted.value(password),
});

const localPostgres = Effect.gen(function* start() {
  const origin = yield* localDatabase;
  const data = yield* Docker.Volume("PostgresData", {});
  yield* Docker.Container("LocalPostgres", {
    environment: {
      POSTGRES_DB: origin.database,
      POSTGRES_USER: origin.user,
      ...postgresPassword(origin.password),
    },
    healthcheck: {
      cmd: `pg_isready -U ${origin.user} -d ${origin.database}`,
      interval: "1 second",
      retries: 60,
      timeout: "2 seconds",
    },
    image: "postgres:17",
    ports: [{ external: `127.0.0.1:${origin.port}`, internal: 5432 }],
    start: true,
    volumes: [{ containerPath: "/var/lib/postgresql/data", hostPath: data.name }],
  });
});

export default Alchemy.Stack(
  "amerik-vitamin",
  {
    providers: Layer.mergeAll(Cloudflare.providers(), Command.providers(), Docker.providers()),
    state: Layer.unwrap(
      AlchemyContext.pipe(
        Effect.map(({ dev }) => (dev ? Alchemy.localState() : Cloudflare.state())),
      ),
    ),
  },
  Effect.gen(function* provision() {
    const stage = yield* deployStage;

    yield* localPostgres.pipe(Effect.when(Effect.map(AlchemyContext, ({ dev }) => dev)));

    const api = yield* ApiWorker;

    const web = yield* Cloudflare.Website.Vite("Web", {
      compatibility: {
        date: "2026-09-08",
        flags: ["nodejs_compat"],
      },
      dev: { port: devWebPort },
      domain: stage === "production" ? productionHost : undefined,
      env: {
        API: api,
      },
      observability: {
        enabled: true,
        logs: { enabled: true, invocationLogs: true },
        traces: { enabled: true },
      },
      rootDir: webRoot,
    });

    const purgeSecret = yield* storeCachePurgeSecret;

    const store = yield* Cloudflare.Website.Vite("Store", {
      cache: { enabled: true },
      compatibility: {
        date: "2026-09-08",
        flags: ["nodejs_compat"],
      },
      dev: { port: devStorePort },
      domain: stage === "production" ? storeBetaHost : undefined,
      env: {
        API: api,
        API_PUBLIC_URL: stage === "production" ? `https://${apiHostname}` : "",
        STORE_CACHE_PURGE_SECRET: purgeSecret,
      },
      observability: {
        enabled: true,
        logs: { enabled: true, invocationLogs: true },
        traces: { enabled: true },
      },
      rootDir: storeRoot,
    });

    const images = yield* ProductImages;

    return {
      apiUrl: api.url.as<string>(),
      imageBucket: images.bucketName,
      storeUrl: store.url.as<string>(),
      webUrl: web.url.as<string>(),
    };
  }).pipe(Effect.provide(ApiWorkerLive)),
);
