import { BrandId, CategoryId, newId, ProductForm, ProductId } from "@amerik/contracts";
import { Database, liveSearchTerms, schema } from "@amerik/db";
import { testDatabase } from "@amerik/db/testing";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Schema from "effect/Schema";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import fixture from "./search-eval.json" with { type: "json" };
import { ScoredQuery, scoreSearch } from "./search-score.ts";
import { searchStoreProducts } from "./storefront.ts";

const runtime = ManagedRuntime.make(testDatabase);

const Fixture = Schema.Struct({
  queries: Schema.Array(ScoredQuery),
  products: Schema.Array(
    Schema.Struct({
      brand: Schema.String,
      name: Schema.String,
      category: Schema.String,
      form: ProductForm,
    }),
  ),
});

const KNOWN_MISSES = ["d3 50000", "50000 д", "mull", "Хүүхдийн магни"];

const loadCatalog = Effect.gen(function* () {
  const db = yield* Database;
  const { products } = yield* Schema.decodeUnknownEffect(Fixture)(fixture);
  const createdAt = DateTime.toDateUtc(yield* DateTime.now);

  const brands = yield* Effect.forEach(
    [...new Set(products.map((product) => product.brand))],
    (name) => Effect.map(newId(BrandId), (id) => ({ id, name, slug: name, createdAt })),
  );

  const categories = yield* Effect.forEach(
    [...new Set(products.map((product) => product.category))],
    (slug, position) =>
      Effect.map(newId(CategoryId), (id) => ({ id, name: slug, slug, position, createdAt })),
  );

  const brandIds = new Map(brands.map(({ id, name }) => [name, id]));
  const categoryIds = new Map(categories.map(({ id, slug }) => [slug, id]));

  const rows = yield* Effect.forEach(products, ({ brand, category, form, name }, index) =>
    Effect.gen(function* () {
      return {
        id: yield* newId(ProductId),
        brandId: yield* Effect.fromNullishOr(brandIds.get(brand)),
        categoryId: yield* Effect.fromNullishOr(categoryIds.get(category)),
        line: name,
        count: 1,
        form,
        name,
        nameMn: name,
        slug: `product-${index}`,
        price: 1000,
        stock: 10,
        createdAt,
      };
    }),
  );

  yield* db.insert(schema.brands).values(brands);
  yield* db.insert(schema.categories).values(categories);
  yield* db.insert(schema.products).values(rows);
});

describe("store search score", () => {
  beforeAll(() => runtime.runPromise(loadCatalog), 60_000);

  afterAll(() => runtime.dispose());

  it("answers every scored customer search except the known misses", async () => {
    const { queries } = Schema.decodeUnknownSync(Fixture)(fixture);

    const verdicts = await runtime.runPromise(
      Effect.flatMap(liveSearchTerms("all"), (terms) => scoreSearch(terms, queries)),
    );

    const newMisses = verdicts
      .filter((verdict) => !verdict.first && !KNOWN_MISSES.includes(verdict.query))
      .map((verdict) => verdict.query);

    expect(newMisses).toEqual([]);
  }, 60_000);

  it("finds products from a partial word through the public search", async () => {
    const found = await runtime.runPromise(searchStoreProducts("mag"));

    expect(found[0]?.name).toMatch(/Magnesium/u);
  });
});
