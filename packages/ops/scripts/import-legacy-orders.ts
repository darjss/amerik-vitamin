import { Database, transaction } from "@amerik/db";
import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { readFile } from "node:fs/promises";

import { LegacyDecisions } from "../src/legacy-decisions.ts";
import { importAndVerifyLegacySnapshot } from "../src/verify-legacy-import.ts";

class ParityMismatch extends Data.TaggedError("ParityMismatch") {}

class Rehearsal extends Data.TaggedError("Rehearsal") {}

const flags = new Set(process.argv.slice(2));

const decisionFiles = process.argv
  .slice(2)
  .filter((flag) => flag.startsWith("--decisions="))
  .map((flag) => flag.slice("--decisions=".length));

const scope = flags.has("--with-open") || decisionFiles.length > 0 ? "all" : "finished";

const readDecisions = Effect.fn("readDecisions")(function* readDecisions(path: string) {
  const text = yield* Effect.promise(() => readFile(path, "utf8"));

  return yield* Schema.decodeUnknownEffect(Schema.fromJsonString(LegacyDecisions))(text);
});

const importOrders = transaction(
  Effect.gen(function* importOrders() {
    const [decisions] = yield* Effect.forEach(decisionFiles, readDecisions);
    const result = yield* importAndVerifyLegacySnapshot("legacy-import", scope, decisions);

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
