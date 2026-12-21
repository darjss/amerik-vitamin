import * as PgClient from "@effect/sql-pg/PgClient";
import { sql } from "drizzle-orm";
import { EffectDrizzleQueryError } from "drizzle-orm/effect-core";
import * as EffectPg from "drizzle-orm/effect-postgres";
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import type * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { isSqlError, SqlError } from "effect/sql/SqlError";

const makeDb = EffectPg.makeWithDefaults();

export class Database extends Context.Service<Database, Effect.Success<typeof makeDb>>()(
  "amerik/Database",
) {
  static readonly layer = Layer.effect(Database, makeDb);

  static readonly fromUrl = (url: Redacted.Redacted<string>) =>
    Database.layer.pipe(Layer.provide(PgClient.layer({ url })));
}

export class DatabaseFault extends Data.TaggedError("DatabaseFault") {}

type DatabaseError = EffectDrizzleQueryError | SqlError;

const PostgresCode = Schema.Struct({ code: Schema.String });

const decodePostgresCode = Schema.decodeUnknownOption(PostgresCode);

const postgresCodeOf = (error: DatabaseError) => {
  const cause = error instanceof SqlError ? error.cause.cause : error.cause;

  const decoded = isSqlError(cause)
    ? decodePostgresCode(cause.cause.cause)
    : decodePostgresCode(cause);

  return Option.getOrUndefined(Option.map(decoded, (entry) => entry.code));
};

export const databaseFault = (error: DatabaseError) =>
  Effect.logError("database error", {
    error: error._tag,
    code: postgresCodeOf(error),
    query: error instanceof EffectDrizzleQueryError ? error.query : undefined,
  }).pipe(Effect.andThen(Effect.die(new DatabaseFault())));

export const dieOnDatabaseError = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(
    Effect.catchIf(
      (error: E): error is Extract<E, DatabaseError> =>
        error instanceof EffectDrizzleQueryError || error instanceof SqlError,
      databaseFault,
    ),
  );

export const transaction = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.flatMap(Database, (db) => db.$client.withTransaction(effect)).pipe(dieOnDatabaseError);

export const ping = Effect.flatMap(Database, (db) => db.execute(sql`SELECT 1`)).pipe(
  dieOnDatabaseError,
);
