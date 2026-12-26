import { BrandId, DuplicateProduct, newId, ProductId, ProductUnavailable } from "@amerik/contracts";
import type { ArchiveProduct, NewProduct, SetPrice, UpdateProduct } from "@amerik/contracts";
import {
  Database,
  dieOnDatabaseError,
  moveStock,
  productRowColumns,
  schema,
  soldOnShelf,
  soldSince,
  transaction,
} from "@amerik/db";
import { and, asc, desc, eq, isNull, or } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { transliterateCyrillicToLatin } from "./search-reader";
import { sold30ByProduct, sold30Since, soldUnits } from "./sold30";
import { soldUnitsOnShelf } from "./stock";

const { brands, categories, orders, products, productTwins, stockMoves, supplierOrderLines } =
  schema;

export const listProducts = Effect.fn("listProducts")(function* listProducts() {
  const db = yield* Database;

  const sold = soldSince(db, yield* sold30Since());
  const shelf = soldOnShelf(db);

  const rows = yield* db
    .select({ ...productRowColumns, soldChange: sold.change, shelfUnits: shelf.units })
    .from(products)
    .innerJoin(brands, eq(brands.id, products.brandId))
    .leftJoin(sold, eq(sold.productId, products.id))
    .leftJoin(shelf, eq(shelf.productId, products.id))
    .orderBy(asc(brands.name), asc(products.name))
    .pipe(dieOnDatabaseError);

  return rows.map(({ images, soldChange, shelfUnits, ...product }) => ({
    ...product,
    image: images[0] ?? null,
    sold30: soldUnits(soldChange),
    soldOnShelf: shelfUnits ?? 0,
  }));
});

const MOVES_SHOWN = 30;

export const getProduct = Effect.fn("getProduct")(function* getProduct(productId: ProductId) {
  const db = yield* Database;

  const [selectedProduct] = yield* db
    .select({
      id: products.id,
      name: products.name,
      nameMn: products.nameMn,
      brand: brands.name,
      category: categories.name,
      categorySlug: categories.slug,
      potency: products.potency,
      count: products.count,
      form: products.form,
      flavor: products.flavor,
      base: products.base,
      price: products.price,
      stock: products.stock,
      weightGrams: products.weightGrams,
      asin: products.asin,
      gtin: products.gtin,
      images: products.images,
      description: products.description,
      label: products.label,
      servingSize: products.servingSize,
      servings: products.servings,
      dailyUnits: products.dailyUnits,
      active: products.active,
      archivedAt: products.archivedAt,
    })
    .from(products)
    .innerJoin(brands, eq(brands.id, products.brandId))
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(eq(products.id, productId))
    .pipe(dieOnDatabaseError);

  const product = yield* selectedProduct === undefined
    ? Effect.fail(new ProductUnavailable({ productId }))
    : Effect.succeed(selectedProduct);

  const moves = yield* db
    .select({
      id: stockMoves.id,
      change: stockMoves.change,
      reason: stockMoves.reason,
      note: stockMoves.note,
      actor: stockMoves.actor,
      createdAt: stockMoves.createdAt,
      orderId: stockMoves.orderId,
      orderNumber: orders.number,
    })
    .from(stockMoves)
    .leftJoin(orders, eq(orders.id, stockMoves.orderId))
    .where(eq(stockMoves.productId, productId))
    .orderBy(desc(stockMoves.createdAt))
    .limit(MOVES_SHOWN)
    .pipe(dieOnDatabaseError);

  const sold = yield* sold30ByProduct([productId]).pipe(dieOnDatabaseError);

  const twins = yield* db
    .select({ twinProductId: productTwins.twinProductId })
    .from(productTwins)
    .where(eq(productTwins.productId, productId))
    .orderBy(asc(productTwins.priority))
    .pipe(dieOnDatabaseError);

  return {
    ...product,
    twinProductIds: twins.map((row) => row.twinProductId),
    sold30: sold.get(productId) ?? 0,
    soldOnShelf: yield* soldUnitsOnShelf(productId).pipe(dieOnDatabaseError),
    moves,
  };
});

const changeProduct = Effect.fn("changeProduct")(function* changeProduct(
  productId: ProductId,
  change: { price: number } | { archivedAt: Date | null },
) {
  const db = yield* Database;

  const updated = yield* db
    .update(products)
    .set(change)
    .where(eq(products.id, productId))
    .returning({ id: products.id })
    .pipe(dieOnDatabaseError);

  yield* updated.length === 0 ? Effect.fail(new ProductUnavailable({ productId })) : Effect.void;
});

export const setPrice = (input: SetPrice) => changeProduct(input.productId, { price: input.price });

export const archiveProduct = Effect.fn("archiveProduct")(function* archiveProduct(
  input: ArchiveProduct,
) {
  const archivedAt = input.archived ? DateTime.toDateUtc(yield* DateTime.now) : null;
  yield* changeProduct(input.productId, { archivedAt });
});

export const catalogOptions = Effect.fn("catalogOptions")(function* catalogOptions() {
  const db = yield* Database;

  const [brandRows, categoryRows] = yield* Effect.all([
    db.select({ name: brands.name }).from(brands).orderBy(asc(brands.name)),
    db
      .select({ slug: categories.slug, name: categories.name })
      .from(categories)
      .orderBy(asc(categories.position)),
  ]).pipe(dieOnDatabaseError);

  return { brands: brandRows.map((brand) => brand.name), categories: categoryRows };
});

export const existingProduct = Effect.fn("existingProduct")(function* existingProduct(
  asin: string | null,
  gtin: string | null,
) {
  const db = yield* Database;

  return asin === null && gtin === null
    ? null
    : yield* db
        .select({ id: products.id })
        .from(products)
        .where(
          or(
            asin === null ? undefined : eq(products.asin, asin),
            gtin === null ? undefined : eq(products.gtin, gtin),
          ),
        )
        .limit(1)
        .pipe(
          dieOnDatabaseError,
          Effect.map(([row]) => row?.id ?? null),
        );
});

const slugify = (text: string) =>
  text
    .toLowerCase()
    .replaceAll(/\p{Script=Cyrillic}+/gu, transliterateCyrillicToLatin)
    .replaceAll(/[^a-z0-9]+/gu, "-")
    .replaceAll(/^-|-$/gu, "");

const same = (column: Parameters<typeof eq>[0], value: string | null) =>
  value === null ? isNull(column) : eq(column, value);

const saveBrandAndFindCategory = Effect.fn("saveBrandAndFindCategory")(
  function* saveBrandAndFindCategory(input: NewProduct | UpdateProduct) {
    const db = yield* Database;
    const slug = slugify(input.brand);

    yield* db
      .insert(brands)
      .values({
        id: yield* newId(BrandId),
        name: input.brand,
        slug,
        createdAt: DateTime.toDateUtc(yield* DateTime.now),
      })
      .onConflictDoNothing();

    const [[brand], [category]] = yield* Effect.all([
      db
        .select({ id: brands.id })
        .from(brands)
        .where(or(eq(brands.name, input.brand), eq(brands.slug, slug)))
        .limit(1),
      db.select({ id: categories.id }).from(categories).where(eq(categories.slug, input.category)),
    ]);

    return {
      brandId: yield* brand === undefined
        ? Effect.die(`saveProduct: brand ${input.brand} not saved`)
        : Effect.succeed(brand.id),
      categoryId: yield* category === undefined
        ? Effect.die(`saveProduct: no category ${input.category}`)
        : Effect.succeed(category.id),
    };
  },
);

const editableColumns = (input: NewProduct | UpdateProduct) => ({
  name: input.name,
  nameMn: input.nameMn,
  potency: input.potency,
  count: input.count,
  form: input.form,
  flavor: input.flavor,
  base: input.base,
  description: input.description,
  images: [...input.images],
  asin: input.asin,
  gtin: input.gtin,
  servingSize: input.servingSize,
  servings: input.servings,
  dailyUnits: input.dailyUnits,
});

const linkSupplierLines = Effect.fn("linkSupplierLines")(function* linkSupplierLines(
  productId: ProductId,
  asin: string | null,
) {
  const db = yield* Database;

  yield* asin === null
    ? Effect.void
    : db
        .update(supplierOrderLines)
        .set({ productId })
        .where(and(eq(supplierOrderLines.asin, asin), isNull(supplierOrderLines.productId)));
});

export const createProduct = Effect.fn("createProduct")(function* createProduct(
  input: NewProduct,
  actor: string,
) {
  const db = yield* Database;
  const { brandId, categoryId } = yield* saveBrandAndFindCategory(input);

  const identity = and(
    eq(products.brandId, brandId),
    eq(products.line, input.line),
    same(products.potency, input.potency),
    eq(products.count, input.count),
    eq(products.form, input.form),
    same(products.flavor, input.flavor),
    same(products.base, input.base),
  );

  const [existing] = yield* db
    .select({ id: products.id })
    .from(products)
    .where(
      or(
        identity,
        and(
          eq(products.brandId, brandId),
          or(eq(products.name, input.name), eq(products.nameMn, input.nameMn)),
        ),
        input.asin === null ? undefined : eq(products.asin, input.asin),
        input.gtin === null ? undefined : eq(products.gtin, input.gtin),
      ),
    )
    .limit(1);

  yield* existing === undefined
    ? Effect.void
    : Effect.fail(new DuplicateProduct({ productId: existing.id }));

  const id = yield* newId(ProductId);
  const slug = slugify(`${input.brand} ${input.name}`);

  const [taken] = yield* db
    .select({ id: products.id })
    .from(products)
    .where(eq(products.slug, slug))
    .limit(1);

  yield* db.insert(products).values({
    ...editableColumns(input),
    id,
    brandId,
    categoryId,
    line: input.line,
    slug: taken === undefined ? slug : `${slug}-${id.slice(-6)}`,
    price: input.price,
    label: input.label,
    createdAt: DateTime.toDateUtc(yield* DateTime.now),
  });

  yield* linkSupplierLines(id, input.asin);

  yield* input.stock > 0
    ? moveStock({
        productId: id,
        change: input.stock,
        reason: "receipt",
        note: "Шинэ бараа",
        actor,
      })
    : Effect.void;

  return id;
}, transaction);

export const updateProduct = Effect.fn("updateProduct")(function* updateProduct(
  input: UpdateProduct,
) {
  const db = yield* Database;

  const [existing] = yield* db
    .select({ id: products.id })
    .from(products)
    .where(eq(products.id, input.productId))
    .limit(1);

  yield* existing === undefined
    ? Effect.fail(new ProductUnavailable({ productId: input.productId }))
    : Effect.void;

  yield* db
    .update(products)
    .set({
      ...editableColumns(input),
      ...(yield* saveBrandAndFindCategory(input)),
      weightGrams: input.weightGrams,
      active: input.active,
      label: input.label,
    })
    .where(eq(products.id, input.productId));

  yield* linkSupplierLines(input.productId, input.asin);

  yield* input.twinProductIds === undefined
    ? Effect.void
    : Effect.gen(function* syncTwins() {
        yield* db.delete(productTwins).where(eq(productTwins.productId, input.productId));

        const uniqueTwins = [...new Set(input.twinProductIds)].filter(
          (twinId) => twinId !== input.productId,
        );

        yield* uniqueTwins.length === 0
          ? Effect.void
          : db.insert(productTwins).values(
              uniqueTwins.map((twinProductId, index) => ({
                productId: input.productId,
                twinProductId,
                priority: index,
              })),
            );
      });
}, transaction);
