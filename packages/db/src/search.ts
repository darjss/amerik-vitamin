import { and, asc, desc, eq, gte, inArray, isNull, or, type SQL, sql, sum } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { Database, dieOnDatabaseError } from "./database.ts";
import { brands, categories, products, searchTerms, stockMoves } from "./schema.ts";

const DEFAULT_SEARCH_LIMIT = 60;

const UNKNOWN_WORD_SIMILARITY = 0.6;

const RANK_WEIGHT = 8;

const LAST_POSITION = RANK_WEIGHT - 1;

export interface SearchGroup {
  readonly core: boolean;
  readonly required: boolean;
  readonly topics: ReadonlyArray<string>;
  readonly brands: ReadonlyArray<string>;
  readonly forms: ReadonlyArray<string>;
  readonly shelves: ReadonlyArray<string>;
  readonly words: ReadonlyArray<string>;
}

const textArray = (values: ReadonlyArray<string>) =>
  sql`ARRAY[${sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  )}]::text[]`;

const whenAny = (values: ReadonlyArray<string>, condition: (list: SQL) => SQL) =>
  values.length === 0 ? [] : [condition(textArray(values))];

const groupMatches = (group: SearchGroup) =>
  or(
    sql`false`,
    ...whenAny(group.topics, (list) => sql`${products.topics} && ${list}`),
    ...whenAny(
      group.brands.map((brand) => brand.toLowerCase()),
      (list) => sql`lower(${brands.name}) = ANY(${list})`,
    ),
    ...whenAny(group.forms, (list) => sql`${products.form}::text = ANY(${list})`),
    ...whenAny(group.shelves, (list) => sql`${categories.slug} = ANY(${list})`),
    ...group.words.map(
      (word) =>
        sql`strict_word_similarity(${word}, concat_ws(' ', ${brands.name}, ${products.name}, ${products.nameMn})) >= ${UNKNOWN_WORD_SIMILARITY}`,
    ),
  );

const matchedCount = (groups: ReadonlyArray<SearchGroup>) =>
  sql<number>`(${sql.join(
    [
      sql`0::int`,
      ...groups.map((group) => sql`(CASE WHEN ${groupMatches(group)} THEN 1 ELSE 0 END)`),
    ],
    sql` + `,
  )})`;

const topicDistance = (groups: ReadonlyArray<SearchGroup>) =>
  sql<number>`(${sql.join(
    [
      sql`0::int`,
      ...groups.flatMap((group) =>
        whenAny(
          group.topics,
          (list) => sql`COALESCE((
            SELECT min((wanted.rank - 1) * ${RANK_WEIGHT}
              + LEAST(array_position(${products.topics}, wanted.topic), ${LAST_POSITION}))
            FROM unnest(${list}) WITH ORDINALITY AS wanted(topic, rank)
            WHERE wanted.topic = ANY(${products.topics})
          ), ${LAST_POSITION})`,
        ),
      ),
    ],
    sql` + `,
  )})`;

const amountMatches = (amounts: ReadonlyArray<string>) =>
  sql<number>`(${sql.join(
    [
      sql`0::int`,
      ...amounts.map(
        (amount) => sql`(replace(${products.name}, ',', '') ~ ${`(^|\\D)${amount}(\\D|$)`})::int`,
      ),
    ],
    sql` + `,
  )})`;

export const findProducts = Effect.fn("findProducts")(function* findProducts(input: {
  readonly text: string;
  readonly groups: ReadonlyArray<SearchGroup>;
  readonly amounts: ReadonlyArray<string>;
  readonly since: Date;
  readonly limit?: number;
}) {
  const db = yield* Database;
  const core = input.groups.filter((group) => group.core);
  const searched = core.length === 0 ? input.groups : core;

  const sold30 = db
    .select({
      productId: stockMoves.productId,
      change: sum(stockMoves.change).mapWith(Number).as("sold_change"),
    })
    .from(stockMoves)
    .where(and(eq(stockMoves.reason, "sale"), gte(stockMoves.createdAt, input.since)))
    .groupBy(stockMoves.productId)
    .as("sold30");

  const coreMatched = matchedCount(core);
  const allMatched = matchedCount(input.groups);

  return yield* db
    .select({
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
      coreMatched: coreMatched.mapWith(Number).as("core_matched"),
      allMatched: allMatched.mapWith(Number).as("all_matched"),
    })
    .from(products)
    .innerJoin(brands, eq(brands.id, products.brandId))
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(sold30, eq(sold30.productId, products.id))
    .where(
      and(
        eq(products.active, true),
        isNull(products.archivedAt),
        ...input.groups.filter((group) => group.required).map(groupMatches),
        searched.length === 0 ? undefined : or(...searched.map(groupMatches)),
      ),
    )
    .orderBy(
      desc(sql`core_matched`),
      desc(sql`all_matched`),
      desc(sql<number>`CASE WHEN ${products.stock} <= 0 THEN 0 ELSE 1 END`),
      asc(topicDistance(input.groups)),
      desc(amountMatches(input.amounts)),
      desc(sql<number>`round(word_similarity(${input.text}, ${products.name})::numeric, 1)`),
      desc(sql<number>`GREATEST(0, -COALESCE(${sold30.change}, 0))`),
      asc(products.name),
    )
    .limit(input.limit ?? DEFAULT_SEARCH_LIMIT);
}, dieOnDatabaseError);

const termColumns = {
  spelling: searchTerms.spelling,
  kind: searchTerms.kind,
  target: searchTerms.target,
  rank: searchTerms.rank,
};

export const liveSearchTerms = Effect.fn("liveSearchTerms")(function* liveSearchTerms(
  letters: ReadonlyArray<string> | "all",
) {
  const db = yield* Database;

  return yield* db
    .select(termColumns)
    .from(searchTerms)
    .where(
      and(
        eq(searchTerms.status, "live"),
        letters === "all"
          ? undefined
          : or(
              eq(searchTerms.kind, "link"),
              inArray(sql`left(${searchTerms.spelling}, 1)`, [...letters]),
            ),
      ),
    )
    .orderBy(asc(searchTerms.rank), asc(searchTerms.spelling));
}, dieOnDatabaseError);

export const refreshProductTopics = Effect.fn("refreshProductTopics")(
  function* refreshProductTopics() {
    const db = yield* Database;
    const fresh = sql`shop.product_topics(${products.name})`;

    yield* db
      .update(products)
      .set({ topics: fresh })
      .where(sql`${products.topics} IS DISTINCT FROM ${fresh}`);
  },
  dieOnDatabaseError,
);
