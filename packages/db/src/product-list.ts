import { LOW_STOCK } from "@amerik/contracts";
import type { BrowseProducts, ProductId, ProductSort, ProductView } from "@amerik/contracts";
import { and, asc, count, desc, eq, gte, inArray, or, type SQL, sql, sum } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";

import { Database, dieOnDatabaseError } from "./database.ts";
import { brands, categories, products, stockMoves } from "./schema.ts";

const escapeLike = (word: string) => word.replaceAll(/[\\%_]/gu, String.raw`\$&`);

const everyWordAppears = (query: string) =>
  and(
    ...query
      .split(/\s+/u)
      .map(
        (word) =>
          sql`concat_ws(' ', ${brands.name}, ${products.name}, ${products.nameMn}) ILIKE ${`%${escapeLike(word)}%`}`,
      ),
  );

const closestFirst = (ids: ReadonlyArray<ProductId>) =>
  ids.length === 0
    ? []
    : [
        asc(
          sql`array_position(ARRAY[${sql.join(
            ids.map((id) => sql`${id}`),
            sql`, `,
          )}]::uuid[], ${products.id})`,
        ),
      ];

export const findProductPage = Effect.fn("findProductPage")(function* findProductPage(
  input: BrowseProducts & {
    readonly found: ReadonlyArray<ProductId>;
    readonly since: Date;
  },
) {
  const db = yield* Database;
  const { found } = input;
  const query = input.query?.trim() ?? "";
  const isSearch = query !== "";

  const sold = db
    .select({
      productId: stockMoves.productId,
      change: sum(stockMoves.change).mapWith(Number).as("sold_change"),
    })
    .from(stockMoves)
    .where(and(eq(stockMoves.reason, "sale"), gte(stockMoves.createdAt, input.since)))
    .groupBy(stockMoves.productId)
    .as("sold30");

  const sold30 = sql<number>`GREATEST(0, -COALESCE(${sold.change}, 0))`.mapWith(Number);
  const isLive = sql`${products.archivedAt} IS NULL`;

  const inView: Record<ProductView, SQL> = {
    attention: sql`(${isLive} AND ${products.stock} <= ${LOW_STOCK})`,
    top: sql`(${isLive} AND ${sold30} > 0)`,
    all: isLive,
    archived: sql`${products.archivedAt} IS NOT NULL`,
    to_order: isLive,
  };

  const byName = [asc(brands.name), asc(products.name), asc(products.id)];

  const bySort = (sort: ProductSort) =>
    Match.value(sort).pipe(
      Match.when("name", () => []),
      Match.when("sold", () => [desc(sold30)]),
      Match.when("stock", () => [asc(products.stock)]),
      Match.when("cheap", () => [asc(products.price)]),
      Match.when("expensive", () => [desc(products.price)]),
      Match.exhaustive,
    );

  const byView = Match.value(input.view).pipe(
    Match.when("attention", () => [asc(products.stock), desc(sold30)]),
    Match.when("top", () => [desc(sold30)]),
    Match.when("to_order", () => [
      desc(sql`(${products.stock} IS NULL OR ${products.stock} > 0)`),
      desc(sold30),
    ]),
    Match.whenOr("all", "archived", () => []),
    Match.exhaustive,
  );

  const order = input.sort === undefined ? [...closestFirst(found), ...byView] : bySort(input.sort);

  const matching = and(
    isSearch
      ? or(everyWordAppears(query), found.length === 0 ? undefined : inArray(products.id, found))
      : undefined,
    input.brand === undefined ? undefined : eq(brands.name, input.brand),
    input.category === undefined ? undefined : eq(categories.slug, input.category),
    input.ids === undefined ? undefined : inArray(products.id, [...input.ids]),
  );

  const shown = isSearch && input.view !== "to_order" ? undefined : inView[input.view];

  const countIn = (condition: SQL | undefined) =>
    condition === undefined
      ? count()
      : sql<number>`count(*) FILTER (WHERE ${condition})`.mapWith(Number);

  const [rows, totals] = yield* Effect.all([
    db
      .select({
        id: products.id,
        name: products.name,
        nameMn: products.nameMn,
        brand: brands.name,
        count: products.count,
        form: products.form,
        images: products.images,
        price: products.price,
        cost: products.cost,
        stock: products.stock,
        archivedAt: products.archivedAt,
        sold30,
      })
      .from(products)
      .innerJoin(brands, eq(brands.id, products.brandId))
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .leftJoin(sold, eq(sold.productId, products.id))
      .where(and(matching, shown))
      .orderBy(...order, ...byName)
      .limit(input.limit),
    db
      .select({
        total: countIn(shown),
        attention: countIn(inView.attention),
        top: countIn(inView.top),
        all: countIn(inView.all),
        archived: countIn(inView.archived),
      })
      .from(products)
      .innerJoin(brands, eq(brands.id, products.brandId))
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .leftJoin(sold, eq(sold.productId, products.id))
      .where(matching),
  ]).pipe(dieOnDatabaseError);

  const { total, ...counts } = totals[0] ?? {
    total: 0,
    attention: 0,
    top: 0,
    all: 0,
    archived: 0,
  };

  return {
    products: rows.map(({ images, ...product }) => ({ ...product, image: images[0] ?? null })),
    total,
    counts,
  };
});
