import { SearchRunId } from "@amerik/contracts";
import { Database } from "@amerik/db";
import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import { undoSearchWords } from "../src/domain/search-undo.ts";

const run = Effect.fn("UndoSearchWords.run")(function* run(input: string | undefined) {
  const runId = yield* Schema.decodeUnknownEffect(SearchRunId)(input);
  const words = yield* undoSearchWords(runId);

  yield* Console.log(
    `${words} search words undone. Cached searches refresh after the next product or stock change.`,
  );
});

const database = Layer.unwrap(Effect.map(Config.Redacted("DATABASE_URL"), Database.fromUrl));

await Effect.runPromise(run(process.argv[2]).pipe(Effect.provide(database)));
