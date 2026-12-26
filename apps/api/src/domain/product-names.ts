import {
  type NameProduct,
  newId,
  ProductUnavailable,
  SearchRunId,
  SearchTermId,
} from "@amerik/contracts";
import { Database, schema, transaction } from "@amerik/db";
import { and, eq } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { spellSearchWord } from "./search-reader";

const { products, searchTerms } = schema;

export const nameProduct = Effect.fn("nameProduct")(function* nameProduct(
  input: NameProduct,
  actor: string,
) {
  const db = yield* Database;
  const createdAt = DateTime.toDateUtc(yield* DateTime.now);
  const runId = yield* newId(SearchRunId);

  yield* db
    .select({ id: products.id })
    .from(products)
    .where(eq(products.id, input.productId))
    .pipe(
      Effect.filterOrFail(
        (found) => found.length > 0,
        () => new ProductUnavailable({ productId: input.productId }),
      ),
    );

  yield* db
    .update(searchTerms)
    .set({ status: "undone" })
    .where(
      and(
        eq(searchTerms.kind, "product"),
        eq(searchTerms.target, input.productId),
        eq(searchTerms.status, "live"),
      ),
    );

  const spelled = input.names
    .map((word) => ({ word, spelling: spellSearchWord(word) }))
    .filter(({ spelling }) => spelling !== "");

  const rows = yield* Effect.forEach(spelled, (name) =>
    Effect.map(newId(SearchTermId), (id) => ({
      ...name,
      id,
      kind: "product" as const,
      target: input.productId,
      status: "live" as const,
      source: actor,
      reason: "the shop's own name for this product",
      runId,
      createdAt,
    })),
  );

  const saved =
    rows.length === 0
      ? []
      : yield* db
          .insert(searchTerms)
          .values(rows)
          .onConflictDoNothing()
          .returning({ word: searchTerms.word });

  return { saved: saved.map(({ word }) => word) };
}, transaction);
