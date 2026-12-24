import { Database, dieOnDatabaseError, schema } from "@amerik/db";
import { and, eq, isNull } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { searchWithIndex } from "./product-search";
import { indexSearchTerms, type SearchTerm } from "./search-reader";

const { brands, categories, products } = schema;

export const ScoredQuery = Schema.Struct({
  query: Schema.String,
  group: Schema.String,
  split: Schema.Literals(["tune", "heldout"]),
  rule: Schema.String,
});

export type ScoredQuery = typeof ScoredQuery.Type;

const TOP = 5;

const NOTHING = "-";

const labelText = (text: string) =>
  text
    .toLowerCase()
    .replaceAll(/(?<=\d),(?=\d)/gu, "")
    .replaceAll("’", "'");

const loadLabels = Effect.fn("loadLabels")(function* loadLabels() {
  const db = yield* Database;

  const rows = yield* db
    .select({
      slug: products.slug,
      name: products.name,
      brand: brands.name,
      category: categories.slug,
    })
    .from(products)
    .innerJoin(brands, eq(brands.id, products.brandId))
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(and(eq(products.active, true), isNull(products.archivedAt)));

  return rows.map((row) => ({
    slug: row.slug,
    text: labelText(`${row.brand} ~ ${row.name} ~ ${row.category}`),
  }));
}, dieOnDatabaseError);

const answersOf = (
  labels: Effect.Success<ReturnType<typeof loadLabels>>,
  rule: string,
): ReadonlySet<string> => {
  const parts = rule.split("&").map((part) => new RegExp(part, "u"));

  return new Set(
    rule === NOTHING
      ? []
      : labels
          .filter((label) => parts.every((part) => part.test(label.text)))
          .map((label) => label.slug),
  );
};

const judge = Effect.fn("judge")(function* judge(
  index: ReturnType<typeof indexSearchTerms>,
  scored: ScoredQuery,
  answers: ReadonlySet<string>,
) {
  const found = yield* searchWithIndex(index, scored.query);
  const slugs = found.products.map((product) => product.slug);

  return {
    ...scored,
    expectsNothing: answers.size === 0,
    first: answers.size === 0 ? slugs.length === 0 : answers.has(slugs[0] ?? ""),
    topFive:
      answers.size === 0
        ? slugs.length === 0
        : slugs.slice(0, TOP).some((slug) => answers.has(slug)),
    shown: slugs.length,
    firstShown: slugs[0] ?? null,
  };
});

export type SearchVerdict = Effect.Success<ReturnType<typeof judge>>;

export const scoreSearch = Effect.fn("scoreSearch")(function* scoreSearch(
  terms: ReadonlyArray<SearchTerm>,
  queries: ReadonlyArray<ScoredQuery>,
) {
  const labels = yield* loadLabels();
  const index = indexSearchTerms(terms);

  return yield* Effect.forEach(queries, (scored) =>
    judge(index, scored, answersOf(labels, scored.rule)),
  );
});
