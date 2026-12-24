import { type LogStoreSearch, newId, SearchLogId } from "@amerik/contracts";
import { Database, dieOnDatabaseError, schema } from "@amerik/db";
import { count, eq } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { ubDate } from "../providers/outbox";
import { findStoreProducts } from "./product-search";
import { normalizeSearchText } from "./search-reader";

const { searchLog } = schema;

const LONGEST_LOGGED = 40;

const SEARCHES_KEPT_A_DAY = 5000;

const mayIdentifySomeone = (query: string) =>
  query.includes("@") || /\d{6,}/u.test(query.replaceAll(/[^\p{L}\p{N}]/gu, ""));

export const logStoreSearch = Effect.fn("logStoreSearch")(function* logStoreSearch(
  input: LogStoreSearch,
) {
  const db = yield* Database;
  const query = normalizeSearchText(input.query);
  const now = yield* DateTime.now;
  const day = ubDate(now);

  const save = Effect.gen(function* saveSearch() {
    const { reading, products } = yield* findStoreProducts(query);

    const outcome =
      products.length > 0 ? "found" : reading.targets.length > 0 ? "not_carried" : "unknown";

    yield* db
      .insert(searchLog)
      .values({
        id: yield* newId(SearchLogId),
        day,
        visitorId: input.visitorId,
        query,
        outcome,
        targets: reading.targets,
        results: products.length,
        createdAt: DateTime.toDateUtc(now),
      })
      .onConflictDoNothing();
  });

  const [today] = yield* db
    .select({ searches: count() })
    .from(searchLog)
    .where(eq(searchLog.day, day));

  const worthKeeping =
    query.length >= 2 &&
    query.length <= LONGEST_LOGGED &&
    !mayIdentifySomeone(input.query.normalize("NFKC")) &&
    (today?.searches ?? 0) < SEARCHES_KEPT_A_DAY;

  yield* Effect.when(save, Effect.succeed(worthKeeping));
}, dieOnDatabaseError);
