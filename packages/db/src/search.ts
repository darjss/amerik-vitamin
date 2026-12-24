import { and, asc, desc, eq, gte, isNull, or, sql, sum } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { Database, dieOnDatabaseError } from "./database.ts";
import { brands, categories, products, stockMoves } from "./schema.ts";

const DEFAULT_SEARCH_LIMIT = 60;

export interface SearchGroup {
  readonly core: boolean;
  readonly required: boolean;
  readonly topics: ReadonlyArray<string>;
  readonly brands: ReadonlyArray<string>;
  readonly forms: ReadonlyArray<string>;
  readonly shelves: ReadonlyArray<string>;
  readonly words: ReadonlyArray<string>;
}

export const searchProductsTrgm = Effect.fn("searchProductsTrgm")(
  function* searchProductsTrgm(input: {
    readonly raw: string;
    readonly phrase: string;
    readonly terms: ReadonlyArray<string>;
    readonly since: Date;
    readonly limit?: number;
  }) {
    const db = yield* Database;
    const maxRows = Math.min(200, Math.max(1, input.limit ?? DEFAULT_SEARCH_LIMIT));

    const sold30 = db
      .select({
        productId: stockMoves.productId,
        change: sum(stockMoves.change).mapWith(Number).as("sold_change"),
      })
      .from(stockMoves)
      .where(and(eq(stockMoves.reason, "sale"), gte(stockMoves.createdAt, input.since)))
      .groupBy(stockMoves.productId)
      .as("sold30");

    const baseSelect = {
      id: products.id,
      slug: products.slug,
      brandId: products.brandId,
      brandName: brands.name,
      brandSlug: brands.slug,
      categoryId: products.categoryId,
      categoryName: categories.name,
      categorySlug: categories.slug,
      line: products.line,
      name: products.name,
      nameMn: products.nameMn,
      potency: products.potency,
      form: products.form,
      count: products.count,
      price: products.price,
      stock: products.stock,
      images: products.images,
      flavor: products.flavor,
      base: products.base,
      servingSize: products.servingSize,
      servings: products.servings,
      dailyUnits: products.dailyUnits,
      soldChange: sold30.change,
    };

    const activeFilter = and(eq(products.active, true), isNull(products.archivedAt));

    return yield* input.terms.length === 0
      ? db
          .select(baseSelect)
          .from(products)
          .innerJoin(brands, eq(brands.id, products.brandId))
          .innerJoin(categories, eq(categories.id, products.categoryId))
          .leftJoin(sold30, eq(sold30.productId, products.id))
          .where(activeFilter)
          .orderBy(
            desc(sql<number>`CASE WHEN COALESCE(${products.stock}, 0) > 0 THEN 1 ELSE 0 END`),
            desc(sql<number>`GREATEST(0, -COALESCE(${sold30.change}, 0))`),
            asc(products.name),
          )
          .limit(maxRows)
          .pipe(dieOnDatabaseError)
      : (() => {
          const primary =
            input.phrase.length > 0
              ? input.phrase
              : input.raw.length > 0
                ? input.raw
                : (input.terms[0] ?? "");

          const prefixPattern = `${primary}%`;
          const containsPattern = `%${primary}%`;

          const termConditions = input.terms.flatMap((term) => {
            const pattern = `%${term}%`;

            return [
              sql`${products.name} ILIKE ${pattern}`,
              sql`${products.nameMn} ILIKE ${pattern}`,
              sql`${products.slug} ILIKE ${pattern}`,
              sql`${products.line} ILIKE ${pattern}`,
              sql`${brands.name} ILIKE ${pattern}`,
              sql`${categories.name} ILIKE ${pattern}`,
              sql`${products.name} % ${term}`,
              sql`${products.nameMn} % ${term}`,
              sql`${products.line} % ${term}`,
              sql`${term} <% ${products.name}`,
              sql`${term} <% ${products.nameMn}`,
              sql`${term} <% ${products.line}`,
              sql`word_similarity(${term}, ${products.name}) >= 0.35`,
              sql`word_similarity(${term}, ${products.nameMn}) >= 0.35`,
              sql`word_similarity(${term}, ${products.line}) >= 0.35`,
              sql`word_similarity(${term}, ${products.slug}) >= 0.5`,
            ];
          });

          const exactOrPrefix = sql<number>`CASE
          WHEN lower(${products.name}) = ${primary} OR lower(${products.nameMn}) = ${primary} OR lower(${products.slug}) = ${input.raw} THEN 3
          WHEN ${products.name} ILIKE ${prefixPattern} OR ${products.nameMn} ILIKE ${prefixPattern} OR ${products.slug} ILIKE ${`${input.raw}%`} OR ${brands.name} ILIKE ${prefixPattern} THEN 2
          WHEN ${products.name} ILIKE ${containsPattern} OR ${products.nameMn} ILIKE ${containsPattern} OR ${products.slug} ILIKE ${`%${input.raw}%`} OR ${products.line} ILIKE ${containsPattern} THEN 1
          ELSE 0
        END`;

          const trgmScore = sql<number>`GREATEST(
          similarity(${products.name}, ${primary}),
          similarity(${products.nameMn}, ${primary}),
          similarity(${products.slug}, ${input.raw}),
          similarity(${products.line}, ${primary}),
          word_similarity(${primary}, ${products.name}),
          word_similarity(${primary}, ${products.nameMn}),
          word_similarity(${primary}, ${brands.name}),
          word_similarity(${primary}, ${categories.name})
        )`;

          return db
            .select(baseSelect)
            .from(products)
            .innerJoin(brands, eq(brands.id, products.brandId))
            .innerJoin(categories, eq(categories.id, products.categoryId))
            .leftJoin(sold30, eq(sold30.productId, products.id))
            .where(and(activeFilter, or(...termConditions)))
            .orderBy(
              desc(exactOrPrefix),
              desc(trgmScore),
              desc(sql<number>`CASE WHEN COALESCE(${products.stock}, 0) > 0 THEN 1 ELSE 0 END`),
              desc(sql<number>`GREATEST(0, -COALESCE(${sold30.change}, 0))`),
              asc(products.name),
            )
            .limit(maxRows)
            .pipe(dieOnDatabaseError);
        })();
  },
);
