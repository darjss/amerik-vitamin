import { BrandId, CategoryId, InvalidSlug, newId } from "@amerik/contracts";
import type { SaveBrand, SaveCategory } from "@amerik/contracts";
import { Database, dieOnDatabaseError, schema } from "@amerik/db";
import { asc, count, eq } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { transliterateCyrillicToLatin } from "./search-reader";

const { brands, categories, products } = schema;

const slugify = (text: string) =>
  transliterateCyrillicToLatin(text)
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, "-")
    .replaceAll(/^-|-$/gu, "");

const resolveSlug = (name: string, provided: string | undefined) => {
  const rawSlug = provided?.trim() ?? "";
  const candidate = rawSlug.length > 0 ? slugify(rawSlug) : slugify(name);

  return candidate.length === 0
    ? Effect.fail(new InvalidSlug({ value: rawSlug.length > 0 ? rawSlug : name }))
    : Effect.succeed(candidate);
};

export const listBrands = Effect.fn("listBrands")(function* listBrands() {
  const db = yield* Database;

  return yield* db
    .select({
      id: brands.id,
      name: brands.name,
      slug: brands.slug,
      logo: brands.logo,
      productCount: count(products.id),
    })
    .from(brands)
    .leftJoin(products, eq(products.brandId, brands.id))
    .groupBy(brands.id)
    .orderBy(asc(brands.name))
    .pipe(dieOnDatabaseError);
});

export const saveBrand = Effect.fn("saveBrand")(function* saveBrand(input: SaveBrand) {
  const db = yield* Database;
  const slug = yield* resolveSlug(input.name, input.slug);
  const logo = input.logo !== null && input.logo.trim().length > 0 ? input.logo.trim() : null;

  return yield* input.id !== undefined
    ? db
        .update(brands)
        .set({ name: input.name, slug, logo })
        .where(eq(brands.id, input.id))
        .pipe(dieOnDatabaseError, Effect.as(input.id))
    : Effect.gen(function* insertBrand() {
        const id = yield* newId(BrandId);
        const now = DateTime.toDateUtc(yield* DateTime.now);

        yield* db
          .insert(brands)
          .values({ id, name: input.name, slug, logo, createdAt: now })
          .pipe(dieOnDatabaseError);

        return id;
      });
});

export const listCategories = Effect.fn("listCategories")(function* listCategories() {
  const db = yield* Database;

  return yield* db
    .select({
      id: categories.id,
      name: categories.name,
      slug: categories.slug,
      position: categories.position,
      productCount: count(products.id),
    })
    .from(categories)
    .leftJoin(products, eq(products.categoryId, categories.id))
    .groupBy(categories.id)
    .orderBy(asc(categories.position), asc(categories.name))
    .pipe(dieOnDatabaseError);
});

export const saveCategory = Effect.fn("saveCategory")(function* saveCategory(input: SaveCategory) {
  const db = yield* Database;
  const slug = yield* resolveSlug(input.name, input.slug);

  return yield* input.id !== undefined
    ? db
        .update(categories)
        .set({ name: input.name, slug, position: input.position })
        .where(eq(categories.id, input.id))
        .pipe(dieOnDatabaseError, Effect.as(input.id))
    : Effect.gen(function* insertCategory() {
        const id = yield* newId(CategoryId);
        const now = DateTime.toDateUtc(yield* DateTime.now);

        yield* db
          .insert(categories)
          .values({ id, name: input.name, slug, position: input.position, createdAt: now })
          .pipe(dieOnDatabaseError);

        return id;
      });
});
