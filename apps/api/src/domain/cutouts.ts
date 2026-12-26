import type { SaveCutout } from "@amerik/contracts";
import { Database, dieOnDatabaseError, schema } from "@amerik/db";
import { eq } from "drizzle-orm";
import * as Effect from "effect/Effect";

const { photoCutouts } = schema;

export const saveCutout = Effect.fn("saveCutout")(function* saveCutout(input: SaveCutout) {
  const db = yield* Database;

  yield* input.cutout === null
    ? db.delete(photoCutouts).where(eq(photoCutouts.photo, input.photo))
    : db
        .insert(photoCutouts)
        .values({ photo: input.photo, ...input.cutout })
        .onConflictDoUpdate({ target: photoCutouts.photo, set: input.cutout });
}, dieOnDatabaseError);
