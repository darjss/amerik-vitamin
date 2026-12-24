import type { SearchRunId } from "@amerik/contracts";
import { Database, refreshProductTopics, schema, transaction } from "@amerik/db";
import { and, eq } from "drizzle-orm";
import * as Effect from "effect/Effect";

const { searchTerms } = schema;

export const undoSearchWords = Effect.fn("undoSearchWords")(function* undoSearchWords(
  runId: SearchRunId,
) {
  const db = yield* Database;

  const undone = yield* db
    .update(searchTerms)
    .set({ status: "undone" })
    .where(and(eq(searchTerms.runId, runId), eq(searchTerms.status, "live")))
    .returning({ word: searchTerms.word });

  yield* refreshProductTopics();

  return undone.length;
}, transaction);
