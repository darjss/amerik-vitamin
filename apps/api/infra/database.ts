import { AlchemyContext } from "alchemy/AlchemyContext";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Command from "alchemy/Command";
import * as Output from "alchemy/Output";
import { retain } from "alchemy/RemovalPolicy";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Redacted from "effect/Redacted";

export const localDatabase = Effect.gen(function* parse() {
  const url = new URL(Redacted.value(yield* Config.Redacted("DATABASE_URL")));

  return {
    database: url.pathname.slice(1),
    host: url.hostname,
    password: Redacted.make(decodeURIComponent(url.password)),
    port: Number(url.port),
    scheme: "postgres" as const,
    user: decodeURIComponent(url.username),
  };
});

const provisionPostgres = Effect.gen(function* provisionPostgres() {
  const { dev } = yield* AlchemyContext;

  return yield* dev
    ? localDatabase.pipe(
        Effect.flatMap((origin) =>
          Cloudflare.Hyperdrive.Connection("Postgres", {
            caching: { disabled: true },
            dev: { ...origin, sslmode: "disable" },
            origin,
          }),
        ),
      )
    : Effect.gen(function* prod() {
        const origin = {
          database: yield* Config.String("PLANETSCALE_DATABASE"),
          host: yield* Config.String("PLANETSCALE_HOST"),
          password: yield* Config.Redacted("PLANETSCALE_PASSWORD"),
          port: 5432,
          scheme: "postgres",
          user: yield* Config.String("PLANETSCALE_USER"),
        } as const;

        const path = yield* Path.Path;

        const migrations = yield* Command.Exec("Migrations", {
          command: "node src/migrate.ts",
          cwd: yield* path.fromFileUrl(new URL("../../../packages/db", import.meta.url)),
          env: {
            DATABASE_URL: Redacted.make(
              `postgres://${encodeURIComponent(origin.user)}:${encodeURIComponent(Redacted.value(origin.password))}` +
                `@${origin.host}:${origin.port}/${encodeURIComponent(origin.database)}?sslmode=verify-full`,
            ),
          },
          memo: false,
          timeout: "5 minutes",
        });

        const fs = yield* FileSystem.FileSystem;

        const authority = yield* Cloudflare.MtlsCertificate.MtlsCertificate(
          "DatabaseCertificateAuthority",
          {
            ca: true,
            certificates: yield* fs.readFileString(
              yield* path.fromFileUrl(new URL("./certificates/isrg-root-x1.pem", import.meta.url)),
            ),
          },
        ).pipe(retain());

        return yield* Cloudflare.Hyperdrive.Connection("Postgres", {
          caching: { disabled: true },
          originConnectionLimit: 5,
          mtls: { caCertificateId: authority.mtlsCertificateId, sslmode: "verify-full" },
          origin: Output.all(Output.asOutput(origin), migrations.hash).pipe(
            Output.map(([resolved]) => resolved),
          ),
        });
      });
});

export const Postgres = (
  globalThis.__ALCHEMY_RUNTIME__
    ? Cloudflare.Hyperdrive.Connection.ref("Postgres")
    : provisionPostgres
).pipe(Effect.orDie);
