import { Database, transaction } from "@amerik/db";
import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { importAndVerifyLegacySnapshot } from "../src/verify-legacy-import.ts";

class ParityMismatch extends Data.TaggedError("ParityMismatch") {}

class Rehearsal extends Data.TaggedError("Rehearsal") {}

const flags = new Set(process.argv.slice(2));

const scope = flags.has("--with-open") ? "all" : "finished";

const importOrders = transaction(
  Effect.gen(function* importOrders() {
    const result = yield* importAndVerifyLegacySnapshot("legacy-import", scope);

    yield* Console.log(JSON.stringify({ scope, ...result }, null, 2));

    yield* Effect.fail(new ParityMismatch()).pipe(Effect.when(Effect.succeed(!result.parity.ok)));

    yield* Effect.fail(new Rehearsal()).pipe(Effect.when(Effect.succeed(!flags.has("--apply"))));

    yield* Console.log("Saving.");
  }),
);

const database = Layer.unwrap(
  Config.Redacted("DATABASE_URL").pipe(Effect.map((url) => Database.fromUrl(url))),
);

await Effect.runPromise(
  importOrders.pipe(
    Effect.catchTag("Rehearsal", () =>
      Console.log("Rehearsal only: everything was undone. Add --apply to save."),
    ),
    Effect.provide(database),
  ),
);
