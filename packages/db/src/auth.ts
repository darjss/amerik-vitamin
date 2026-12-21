import { effectPgCodecs } from "drizzle-orm/effect-postgres";
import { drizzle } from "drizzle-orm/pg-proxy";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { Database, dieOnDatabaseError } from "./database.ts";
import { accounts, sessions, users, verifications } from "./schema.ts";

export const authTables = { users, sessions, accounts, verifications };

const RawResult = Schema.Struct({ rows: Schema.Array(Schema.Unknown), rowCount: Schema.Number });

export const promiseDatabase = Effect.gen(function* promiseDatabase() {
  const db = yield* Database;
  const run = Effect.runPromiseWith(yield* Effect.context<never>());

  return drizzle(
    (sql, params, method) => {
      const statement = db.$client.unsafe(sql, params);

      const rows: Effect.Effect<Array<unknown>> =
        method === "all"
          ? statement.values.pipe(
              Effect.map((values) => [...values]),
              dieOnDatabaseError,
            )
          : statement.raw.pipe(
              dieOnDatabaseError,
              Effect.flatMap(Schema.decodeUnknownEffect(RawResult)),
              Effect.orDie,
              Effect.map((result) =>
                Object.assign([...result.rows], { rowCount: result.rowCount }),
              ),
            );

      return run(
        rows.pipe(
          Effect.map((all) => ({ rows: all })),
          Effect.annotateLogs("sql", sql),
        ),
      );
    },
    { codecs: effectPgCodecs },
  );
});
