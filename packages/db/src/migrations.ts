import { migrate } from "drizzle-orm/effect-postgres/migrator";
import * as Effect from "effect/Effect";

import { Database } from "./database.ts";

export const applyMigrations = Effect.gen(function* applyMigrations() {
  const db = yield* Database;

  yield* migrate(db, {
    migrationsFolder: new URL("../migrations", import.meta.url).pathname,
    migrationsSchema: "shop",
    migrationsTable: "migrations",
  }).pipe(Effect.orDie);
});
