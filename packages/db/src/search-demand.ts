import { and, countDistinct, desc, eq, gte, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { Database, dieOnDatabaseError } from "./database.ts";
import { searchLog } from "./schema.ts";

export const wordsNobodyUnderstood = Effect.fn("wordsNobodyUnderstood")(
  function* wordsNobodyUnderstood(input: { readonly since: Date; readonly people: number }) {
    const db = yield* Database;
    const people = countDistinct(searchLog.visitorId);

    return yield* db
      .select({ word: searchLog.query, people })
      .from(searchLog)
      .where(and(eq(searchLog.outcome, "unknown"), gte(searchLog.createdAt, input.since)))
      .groupBy(searchLog.query)
      .having(gte(people, input.people))
      .orderBy(desc(people));
  },
  dieOnDatabaseError,
);

export const askedButNotSold = Effect.fn("askedButNotSold")(function* askedButNotSold(since: Date) {
  const db = yield* Database;
  const target = sql<string>`unnest(${searchLog.targets})`;

  const asked = db
    .select({ visitorId: searchLog.visitorId, target: target.as("target") })
    .from(searchLog)
    .where(and(eq(searchLog.outcome, "not_carried"), gte(searchLog.createdAt, since)))
    .as("asked");

  const people = countDistinct(asked.visitorId);

  return yield* db
    .select({ target: asked.target, people })
    .from(asked)
    .groupBy(asked.target)
    .orderBy(desc(people))
    .limit(5);
}, dieOnDatabaseError);
