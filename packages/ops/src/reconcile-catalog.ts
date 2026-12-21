import { BrandId, CategoryId, newId, ProductForm, ProductId } from "@amerik/contracts";
import { Database, dieOnDatabaseError, schema, transaction } from "@amerik/db";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

const { brands, categories, products, slugHistory } = schema;

export const LegacyCatalogRow = Schema.Struct({
  legacyId: Schema.Int,
  slug: Schema.String,
  name: Schema.String,
  nameMn: Schema.String,
  brandName: Schema.String,
  brandSlug: Schema.String,
  categoryName: Schema.String,
  categorySlug: Schema.String,
  price: Schema.Int,
  stock: Schema.NullOr(Schema.Int),
  cost: Schema.NullOr(Schema.Int),
  weightGrams: Schema.NullOr(Schema.Int),
  images: Schema.Array(Schema.String),
  active: Schema.Boolean,
  count: Schema.Int,
  form: ProductForm,
  line: Schema.String,
  potency: Schema.NullOr(Schema.String),
  description: Schema.NullOr(Schema.String),
});

export type LegacyCatalogRow = typeof LegacyCatalogRow.Type;

export interface MissingSkuEntry {
  readonly legacyId: number;
  readonly slug: string;
  readonly name: string;
  readonly nameMn: string;
  readonly brandSlug: string;
  readonly price: number;
  readonly stock: number | null;
  readonly hasWeight: boolean;
  readonly hasCost: boolean;
}

export interface MissingWeightEntry {
  readonly slug: string;
  readonly name: string;
  readonly form: ProductForm;
  readonly priority: "tub" | "standard";
  readonly source: "shop" | "missing_legacy";
  readonly price: number;
}

export interface MissingCostEntry {
  readonly slug: string;
  readonly name: string;
  readonly source: "shop" | "missing_legacy";
  readonly cost: null;
}

export interface SlugRedirectEntry {
  readonly legacyId: number;
  readonly legacySlug: string;
  readonly targetSlug: string;
  readonly targetProductId: ProductId;
}

export interface CatalogGapReport {
  readonly totalLegacy: number;
  readonly totalShop: number;
  readonly activeLegacy: number;
  readonly missingSkus: ReadonlyArray<MissingSkuEntry>;
  readonly missingWeights: ReadonlyArray<MissingWeightEntry>;
  readonly missingCosts: ReadonlyArray<MissingCostEntry>;
  readonly slugRedirectsNeeded: ReadonlyArray<SlugRedirectEntry>;
}

export interface ReconcileCatalogOptions {
  readonly dryRun: boolean;
  readonly actor: string;
}

export interface ReconcileCatalogResult {
  readonly dryRun: boolean;
  readonly actor: string;
  readonly brandsCreated: number;
  readonly categoriesCreated: number;
  readonly productsInserted: number;
  readonly slugRedirectsInserted: number;
  readonly existingUntouched: number;
  readonly inactiveSkipped: number;
}

const TUB_KEYWORD_PATTERN =
  /\b(powder|protein|whey|creatine|collagen|tub|gainer|casein|pre[- ]?workout|electrolytes|greens)\b/iu;

const TablePresenceRow = Schema.Struct({
  exists: Schema.Boolean,
});

const decodeRows = <S extends Schema.Top>(schemaDef: S) =>
  Schema.decodeUnknownEffect(Schema.Array(schemaDef));

const normalizePositiveInt = (value: number | null): number | null =>
  value !== null && value > 0 ? value : null;

const normalizeCount = (value: number): number => (value > 0 ? value : 1);

const classifyWeightPriority = (
  form: ProductForm,
  name: string,
  line: string,
  slug: string,
): "tub" | "standard" =>
  form === "powder" || TUB_KEYWORD_PATTERN.test(`${name} ${line} ${slug}`) ? "tub" : "standard";

const productIdentityKey = (
  brandId: BrandId,
  line: string,
  potency: string | null,
  count: number,
  form: ProductForm,
) => `${brandId}\0${line}\0${potency ?? ""}\0${count}\0${form}`;

const SELECT_LEGACY_CATALOG_SQL = `
  SELECT
    p.id::int AS "legacyId",
    btrim(p.slug) AS slug,
    btrim(p.name) AS name,
    coalesce(nullif(btrim(p.name_mn), ''), btrim(p.name)) AS "nameMn",
    coalesce(nullif(btrim(b.name), ''), 'Unknown Brand') AS "brandName",
    coalesce(nullif(btrim(b.slug), ''), 'unknown-brand') AS "brandSlug",
    coalesce(nullif(btrim(c.name), ''), 'Supplements') AS "categoryName",
    coalesce(nullif(btrim(c.slug), ''), 'supplements') AS "categorySlug",
    greatest(0, coalesce(p.price, 0))::int AS price,
    p.stock::int AS stock,
    NULL::int AS cost,
    CASE WHEN coalesce(p.weight_grams, 0) > 0 THEN p.weight_grams::int ELSE NULL END AS "weightGrams",
    coalesce(p.images, ARRAY[]::text[]) AS images,
    (p.status = 'active' AND p.deleted_at IS NULL) AS active,
    CASE WHEN coalesce(p.count, 0) > 0 THEN p.count::int ELSE 1 END AS count,
    CASE
      WHEN p.form IN ('softgel', 'capsule', 'tablet', 'chewable', 'gummy', 'lozenge', 'powder', 'liquid', 'drops', 'other') THEN p.form
      ELSE 'other'
    END AS form,
    coalesce(nullif(btrim(p.line), ''), btrim(p.name)) AS line,
    nullif(btrim(p.potency), '') AS potency,
    nullif(btrim(p.description), '') AS description
  FROM public.ecom_vit_product p
  LEFT JOIN public.ecom_vit_brand b ON b.id = p.brand_id
  LEFT JOIN public.ecom_vit_category c ON c.id = p.category_id
  WHERE nullif(btrim(p.slug), '') IS NOT NULL
  ORDER BY p.id
`;

export const readLegacyCatalogFromDb = Effect.fn("Ops.readLegacyCatalogFromDb")(
  function* readLegacyCatalogFromDb() {
    const db = yield* Database;

    const presence = yield* db.$client
      .unsafe(`SELECT to_regclass('public.ecom_vit_product') IS NOT NULL AS exists`)
      .pipe(Effect.flatMap(decodeRows(TablePresenceRow)));

    const exists = presence[0]?.exists === true;

    const rawRows = yield* exists
      ? db.$client.unsafe(SELECT_LEGACY_CATALOG_SQL)
      : Effect.succeed([]);

    return yield* decodeRows(LegacyCatalogRow)(rawRows);
  },
  dieOnDatabaseError,
);

const loadCatalogState = Effect.fn("Ops.loadCatalogState")(function* loadCatalogState() {
  const db = yield* Database;
  const brandRows = yield* db.select().from(brands);
  const categoryRows = yield* db.select().from(categories);
  const productRows = yield* db.select().from(products);
  const historyRows = yield* db.select().from(slugHistory);

  const brandBySlug = new Map(brandRows.map((row) => [row.slug, row]));
  const brandById = new Map(brandRows.map((row) => [row.id, row]));
  const categoryBySlug = new Map(categoryRows.map((row) => [row.slug, row]));
  const productBySlug = new Map(productRows.map((row) => [row.slug, row]));
  const productById = new Map(productRows.map((row) => [row.id, row]));
  const historyBySlug = new Map(historyRows.map((row) => [row.slug, row.productId]));

  const productByBrandName = new Map(
    productRows.map((row) => [`${row.brandId}\0${row.name}`, row]),
  );

  const productByBrandNameMn = new Map(
    productRows.map((row) => [`${row.brandId}\0${row.nameMn}`, row]),
  );

  const productByIdentity = new Map(
    productRows.map((row) => [
      productIdentityKey(row.brandId, row.line, row.potency, row.count, row.form),
      row,
    ]),
  );

  const maxCategoryPosition = categoryRows.reduce(
    (maxPos, row) => (row.position > maxPos ? row.position : maxPos),
    0,
  );

  return {
    brandRows,
    categoryRows,
    productRows,
    historyRows,
    brandBySlug,
    brandById,
    categoryBySlug,
    productBySlug,
    productById,
    historyBySlug,
    productByBrandName,
    productByBrandNameMn,
    productByIdentity,
    maxCategoryPosition,
  };
});

const matchExistingProduct = (
  row: LegacyCatalogRow,
  brandId: BrandId | undefined,
  state: Effect.Success<ReturnType<typeof loadCatalogState>>,
) => {
  const bySlug = state.productBySlug.get(row.slug);
  const byHistoryId = state.historyBySlug.get(row.slug);
  const byHistory = byHistoryId === undefined ? undefined : state.productById.get(byHistoryId);

  const byName =
    brandId === undefined ? undefined : state.productByBrandName.get(`${brandId}\0${row.name}`);

  const byNameMn =
    brandId === undefined ? undefined : state.productByBrandNameMn.get(`${brandId}\0${row.nameMn}`);

  const byIdentity =
    brandId === undefined
      ? undefined
      : state.productByIdentity.get(
          productIdentityKey(brandId, row.line, row.potency, normalizeCount(row.count), row.form),
        );

  return bySlug !== undefined
    ? { kind: "exact" as const, product: bySlug }
    : byHistory !== undefined
      ? { kind: "history" as const, product: byHistory }
      : byName !== undefined
        ? { kind: "redirect" as const, product: byName }
        : byNameMn !== undefined
          ? { kind: "redirect" as const, product: byNameMn }
          : byIdentity !== undefined
            ? { kind: "redirect" as const, product: byIdentity }
            : { kind: "missing" as const, product: undefined };
};

const auditCatalogGapWorkflow = Effect.fn("Ops.auditCatalogGap")(function* auditCatalogGapWorkflow(
  providedRows?: ReadonlyArray<LegacyCatalogRow>,
) {
  const legacyRows = providedRows === undefined ? yield* readLegacyCatalogFromDb() : providedRows;

  const state = yield* loadCatalogState();
  const activeRows = legacyRows.filter((row) => row.active);

  const missingSkus: Array<MissingSkuEntry> = [];
  const slugRedirectsNeeded: Array<SlugRedirectEntry> = [];
  const missingWeights: Array<MissingWeightEntry> = [];
  const missingCosts: Array<MissingCostEntry> = [];

  for (const product of state.productRows) {
    const _weightPush =
      product.weightGrams === null
        ? missingWeights.push({
            slug: product.slug,
            name: product.name,
            form: product.form,
            priority: classifyWeightPriority(
              product.form,
              product.name,
              product.line,
              product.slug,
            ),
            source: "shop",
            price: product.price,
          })
        : 0;

    const _costPush =
      product.cost === null
        ? missingCosts.push({
            slug: product.slug,
            name: product.name,
            source: "shop",
            cost: null,
          })
        : 0;
  }

  for (const row of activeRows) {
    const brandId = state.brandBySlug.get(row.brandSlug)?.id;
    const match = matchExistingProduct(row, brandId, state);
    const normalizedWeight = normalizePositiveInt(row.weightGrams);
    const normalizedCost = normalizePositiveInt(row.cost);

    const _skuPush =
      match.kind === "missing"
        ? missingSkus.push({
            legacyId: row.legacyId,
            slug: row.slug,
            name: row.name,
            nameMn: row.nameMn,
            brandSlug: row.brandSlug,
            price: row.price,
            stock: row.stock,
            hasWeight: normalizedWeight !== null,
            hasCost: normalizedCost !== null,
          })
        : 0;

    const _redirectPush =
      match.kind === "redirect"
        ? slugRedirectsNeeded.push({
            legacyId: row.legacyId,
            legacySlug: row.slug,
            targetSlug: match.product.slug,
            targetProductId: match.product.id,
          })
        : 0;

    const _weightPush =
      match.kind === "missing" && normalizedWeight === null
        ? missingWeights.push({
            slug: row.slug,
            name: row.name,
            form: row.form,
            priority: classifyWeightPriority(row.form, row.name, row.line, row.slug),
            source: "missing_legacy",
            price: row.price,
          })
        : 0;

    const _costPush =
      match.kind === "missing" && normalizedCost === null
        ? missingCosts.push({
            slug: row.slug,
            name: row.name,
            source: "missing_legacy",
            cost: null,
          })
        : 0;
  }

  missingWeights.sort((a, b) => {
    const priorityRank = (priority: "tub" | "standard") => (priority === "tub" ? 0 : 1);
    const diff = priorityRank(a.priority) - priorityRank(b.priority);

    return diff !== 0
      ? diff
      : b.price !== a.price
        ? b.price - a.price
        : a.slug.localeCompare(b.slug);
  });

  const report: CatalogGapReport = {
    totalLegacy: legacyRows.length,
    totalShop: state.productRows.length,
    activeLegacy: activeRows.length,
    missingSkus,
    missingWeights,
    missingCosts,
    slugRedirectsNeeded,
  };

  return report;
});

export const auditCatalogGap = (providedRows?: ReadonlyArray<LegacyCatalogRow>) =>
  auditCatalogGapWorkflow(providedRows).pipe(dieOnDatabaseError);

export const reconcileCatalog = Effect.fn("Ops.reconcileCatalog")(function* reconcileCatalog(
  rows: ReadonlyArray<LegacyCatalogRow>,
  options: ReconcileCatalogOptions,
) {
  return yield* transaction(
    Effect.gen(function* runReconciliation() {
      const db = yield* Database;
      const now = DateTime.toDateUtc(yield* DateTime.now);
      const initialState = yield* loadCatalogState();
      const activeRows = rows.filter((row) => row.active);
      const inactiveSkipped = rows.length - activeRows.length;

      const missingBrands = Array.from(
        new Map(
          activeRows.flatMap((row) =>
            initialState.brandBySlug.has(row.brandSlug)
              ? []
              : [[row.brandSlug, { name: row.brandName, slug: row.brandSlug }] as const],
          ),
        ).values(),
      );

      const missingCategories = Array.from(
        new Map(
          activeRows.flatMap((row) =>
            initialState.categoryBySlug.has(row.categorySlug)
              ? []
              : [[row.categorySlug, { name: row.categoryName, slug: row.categorySlug }] as const],
          ),
        ).values(),
      );

      const brandInserts = yield* Effect.forEach(missingBrands, (brand) =>
        newId(BrandId).pipe(
          Effect.map((id) => ({
            id,
            name: brand.name,
            slug: brand.slug,
            logo: null,
            createdAt: now,
          })),
        ),
      );

      const categoryInserts = yield* Effect.forEach(missingCategories, (category, index) =>
        newId(CategoryId).pipe(
          Effect.map((id) => ({
            id,
            name: category.name,
            slug: category.slug,
            position: initialState.maxCategoryPosition + index + 1,
            createdAt: now,
          })),
        ),
      );

      const brandsCreated =
        brandInserts.length === 0 || options.dryRun
          ? brandInserts.length
          : (yield* db
              .insert(brands)
              .values(brandInserts)
              .onConflictDoNothing()
              .returning({ id: brands.id })).length;

      const categoriesCreated =
        categoryInserts.length === 0 || options.dryRun
          ? categoryInserts.length
          : (yield* db
              .insert(categories)
              .values(categoryInserts)
              .onConflictDoNothing()
              .returning({ id: categories.id })).length;

      const state = options.dryRun ? initialState : yield* loadCatalogState();

      const brandIdBySlug = new Map<string, BrandId>([
        ...Array.from(state.brandBySlug.entries(), ([slug, row]) => [slug, row.id] as const),
        ...brandInserts.map((row) => [row.slug, row.id] as const),
      ]);

      const categoryIdBySlug = new Map<string, CategoryId>([
        ...Array.from(state.categoryBySlug.entries(), ([slug, row]) => [slug, row.id] as const),
        ...categoryInserts.map((row) => [row.slug, row.id] as const),
      ]);

      const pendingProductInserts: Array<typeof products.$inferInsert> = [];
      const pendingRedirects: Array<typeof slugHistory.$inferInsert> = [];
      const claimedSlugs = new Set<string>(state.productBySlug.keys());
      const claimedHistory = new Set<string>(state.historyBySlug.keys());

      const claimedIdentities = new Map<string, ProductId>(
        Array.from(state.productByIdentity.entries(), ([key, row]) => [key, row.id]),
      );

      const claimedBrandNames = new Map<string, ProductId>(
        Array.from(state.productByBrandName.entries(), ([key, row]) => [key, row.id]),
      );

      const claimedBrandNamesMn = new Map<string, ProductId>(
        Array.from(state.productByBrandNameMn.entries(), ([key, row]) => [key, row.id]),
      );

      let existingUntouched = 0;

      for (const row of activeRows) {
        const brandId = yield* Effect.fromNullishOr(brandIdBySlug.get(row.brandSlug)).pipe(
          Effect.orDie,
        );

        const categoryId = yield* Effect.fromNullishOr(categoryIdBySlug.get(row.categorySlug)).pipe(
          Effect.orDie,
        );

        const normalizedCount = normalizeCount(row.count);

        const identityKey = productIdentityKey(
          brandId,
          row.line,
          row.potency,
          normalizedCount,
          row.form,
        );

        const brandNameKey = `${brandId}\0${row.name}`;
        const brandNameMnKey = `${brandId}\0${row.nameMn}`;

        const alreadyKnown = claimedSlugs.has(row.slug) || claimedHistory.has(row.slug);

        const redirectTarget =
          claimedBrandNames.get(brandNameKey) ??
          claimedBrandNamesMn.get(brandNameMnKey) ??
          claimedIdentities.get(identityKey);

        const _step = yield* alreadyKnown
          ? Effect.sync(() => {
              existingUntouched += 1;
            })
          : redirectTarget !== undefined
            ? Effect.sync(() => {
                pendingRedirects.push({ slug: row.slug, productId: redirectTarget });
                claimedHistory.add(row.slug);
                existingUntouched += 1;
              })
            : newId(ProductId).pipe(
                Effect.map((id) => {
                  pendingProductInserts.push({
                    id,
                    brandId,
                    categoryId,
                    line: row.line,
                    potency: row.potency,
                    count: normalizedCount,
                    form: row.form,
                    flavor: null,
                    base: null,
                    name: row.name,
                    nameMn: row.nameMn,
                    slug: row.slug,
                    price: row.price,
                    stock: row.stock,
                    cost: normalizePositiveInt(row.cost),
                    images: [...row.images],
                    description: row.description,
                    weightGrams: normalizePositiveInt(row.weightGrams),
                    active: true,
                    createdAt: now,
                  });

                  claimedSlugs.add(row.slug);
                  claimedIdentities.set(identityKey, id);
                  claimedBrandNames.set(brandNameKey, id);
                  claimedBrandNamesMn.set(brandNameMnKey, id);
                }),
              );
      }

      const productsInserted =
        pendingProductInserts.length === 0 || options.dryRun
          ? pendingProductInserts.length
          : (yield* db
              .insert(products)
              .values(pendingProductInserts)
              .onConflictDoNothing()
              .returning({ id: products.id })).length;

      const slugRedirectsInserted =
        pendingRedirects.length === 0 || options.dryRun
          ? pendingRedirects.length
          : (yield* db
              .insert(slugHistory)
              .values(pendingRedirects)
              .onConflictDoNothing({ target: slugHistory.slug })
              .returning({ slug: slugHistory.slug })).length;

      const result: ReconcileCatalogResult = {
        dryRun: options.dryRun,
        actor: options.actor,
        brandsCreated,
        categoriesCreated,
        productsInserted,
        slugRedirectsInserted,
        existingUntouched,
        inactiveSkipped,
      };

      return result;
    }),
  );
}, dieOnDatabaseError);
