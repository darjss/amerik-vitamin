import { BrandId, CategoryId, ProductId } from "@amerik/contracts";
import { Database, schema } from "@amerik/db";
import { testDatabase } from "@amerik/db/testing";
import { eq } from "drizzle-orm";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { describe, expect, it } from "vite-plus/test";

import { auditCatalogGap, readLegacyCatalogFromDb, reconcileCatalog } from "./reconcile-catalog.ts";
import { importAndVerifyLegacySnapshot, verifyLegacyParity } from "./verify-legacy-import.ts";

const { brands, categories, legacyOrderLines, orders, payments, products, slugHistory } = schema;

const FIXED_DATE = DateTime.toDateUtc(DateTime.makeUnsafe("2026-12-01T08:00:00Z"));

const EXISTING_BRAND_ID = BrandId.make("01940000-0900-7123-8000-000000000001");

const EXISTING_CATEGORY_ID = CategoryId.make("01940000-0901-7123-8000-000000000001");

const EXISTING_PRODUCT_ID = ProductId.make("01940000-0902-7123-8000-000000000001");

const RENAMED_PRODUCT_ID = ProductId.make("01940000-0902-7123-8000-000000000002");

const SETUP_LEGACY_DDL = [
  `CREATE TABLE public.ecom_vit_brand (
    id integer PRIMARY KEY,
    name text NOT NULL,
    slug text NOT NULL UNIQUE
  )`,
  `CREATE TABLE public.ecom_vit_category (
    id integer PRIMARY KEY,
    name text NOT NULL,
    slug text NOT NULL UNIQUE
  )`,
  `CREATE TABLE public.ecom_vit_customer (
    id integer PRIMARY KEY,
    phone text,
    address text,
    created_at timestamp without time zone NOT NULL,
    deleted_at timestamp without time zone
  )`,
  `CREATE TABLE public.ecom_vit_product (
    id integer PRIMARY KEY,
    slug text NOT NULL UNIQUE,
    name text NOT NULL,
    name_mn text,
    brand_id integer REFERENCES public.ecom_vit_brand(id),
    category_id integer REFERENCES public.ecom_vit_category(id),
    price integer NOT NULL,
    stock integer,
    weight_grams integer,
    images text[],
    status text NOT NULL,
    count integer,
    form text,
    line text,
    potency text,
    description text,
    deleted_at timestamp without time zone
  )`,
  `CREATE TABLE public.ecom_vit_order (
    id integer PRIMARY KEY,
    order_number varchar(8) NOT NULL UNIQUE,
    customer_phone text NOT NULL,
    status text NOT NULL,
    source text,
    delivery_provider text NOT NULL,
    address text,
    notes text,
    total integer NOT NULL,
    created_at timestamp without time zone NOT NULL,
    updated_at timestamp without time zone NOT NULL,
    deleted_at timestamp without time zone
  )`,
  `CREATE TABLE public.ecom_vit_order_detail (
    id integer PRIMARY KEY,
    order_id integer NOT NULL,
    product_id integer NOT NULL REFERENCES public.ecom_vit_product(id),
    quantity integer NOT NULL,
    price integer,
    deleted_at timestamp without time zone
  )`,
  `CREATE TABLE public.ecom_vit_payment (
    id integer PRIMARY KEY,
    order_id integer NOT NULL,
    amount integer NOT NULL,
    provider text NOT NULL,
    invoice_id text,
    payment_number text,
    status text NOT NULL,
    created_at timestamp without time zone NOT NULL,
    updated_at timestamp without time zone NOT NULL,
    deleted_at timestamp without time zone
  )`,
  `CREATE TABLE public.ecom_vit_khaan_consumed_transaction (
    id integer PRIMARY KEY,
    payment_number text NOT NULL,
    fingerprint text NOT NULL
  )`,
];

const SEED_LEGACY_ROWS = [
  `INSERT INTO public.ecom_vit_brand (id, name, slug) VALUES
    (1, 'Nordic Synthetic', 'nordic-synthetic'),
    (2, 'Optimum Synthetic', 'optimum-synthetic')`,
  `INSERT INTO public.ecom_vit_category (id, name, slug) VALUES
    (1, 'Vitamins', 'vitamins'),
    (2, 'Proteins', 'proteins')`,
  `INSERT INTO public.ecom_vit_customer (id, phone, address, created_at, deleted_at) VALUES
    (101, '99001122', 'Khan-Uul 1', '2026-12-01 05:00:00', NULL),
    (102, '88001122', 'Bayanzurkh 3', '2026-12-01 06:00:00', NULL),
    (103, '77001122', 'Deleted user', '2026-12-01 06:30:00', '2026-12-02 00:00:00')`,
  `INSERT INTO public.ecom_vit_product
    (id, slug, name, name_mn, brand_id, category_id, price, stock, weight_grams, images, status, count, form, line, potency, description, deleted_at)
  VALUES
    (501, 'magnesium-glycinate-120', 'Magnesium Glycinate 120', 'Магни глицинат 120', 1, 1, 65000, 99, 0, ARRAY['https://cdn.example/mag.webp'], 'active', 120, 'capsule', 'Magnesium Glycinate', '400mg', 'Gentle magnesium', NULL),
    (502, 'old-vitamin-d3-k2-240', 'Vitamin D3 K2 240', 'Д3 К2 240', 1, 1, 75000, 14, 180, ARRAY['https://cdn.example/d3.webp'], 'active', 240, 'softgel', 'Vitamin D3+K2', '5000 IU', 'Daily vitamin D3', NULL),
    (503, 'whey-protein-tub-2lb', 'Gold Whey Protein Powder Tub 2lb', 'Уураг 2lb', 2, 2, 185000, 6, 0, ARRAY['https://cdn.example/whey.webp'], 'active', 30, 'powder', 'Whey Protein', '24g', 'Heavy tub powder', NULL),
    (504, 'zinc-picolinate-60', 'Zinc Picolinate 60', 'Цайр 60', 1, 1, 45000, 11, 0, ARRAY['https://cdn.example/zinc.webp'], 'active', 60, 'capsule', 'Zinc Picolinate', '50mg', 'Immune mineral', NULL),
    (505, 'draft-iron-30', 'Draft Iron 30', 'Төмөр 30', 1, 1, 35000, 2, 0, ARRAY[]::text[], 'draft', 30, 'tablet', 'Iron', '65mg', NULL, NULL)`,
  `INSERT INTO public.ecom_vit_order
    (id, order_number, customer_phone, status, delivery_provider, address, notes, total, created_at, updated_at, deleted_at)
  VALUES
    (1001, 'ORD2001', '99001122', 'pending', 'tu-delivery', 'Khan-Uul 1 apt 2', 'Call before', 256000, '2026-12-01 07:00:00', '2026-12-01 07:10:00', NULL),
    (1002, 'ORD2002', '88001122', 'delivered', 'self', 'Bayanzurkh 3', NULL, 120000, '2026-12-02 08:00:00', '2026-12-02 10:00:00', NULL),
    (1003, 'ORD2003', '99001122', 'cancelled', 'tu-delivery', 'Soft deleted order', NULL, 45000, '2026-12-02 09:00:00', '2026-12-02 09:00:00', '2026-12-02 11:00:00')`,
  `INSERT INTO public.ecom_vit_order_detail (id, order_id, product_id, quantity, price, deleted_at) VALUES
    (3001, 1001, 501, 1, 65000, NULL),
    (3002, 1001, 503, 1, 185000, NULL),
    (3003, 1002, 502, 1, 75000, NULL),
    (3004, 1002, 504, 1, 45000, NULL),
    (3005, 1003, 504, 1, 45000, NULL)`,
  `INSERT INTO public.ecom_vit_payment
    (id, order_id, amount, provider, invoice_id, payment_number, status, created_at, updated_at, deleted_at)
  VALUES
    (2001, 1001, 150000, 'qpay', 'inv-2001-a', 'PAY-2001-A', 'success', '2026-12-01 07:02:00', '2026-12-01 07:03:00', NULL),
    (2002, 1001, 106000, 'transfer', NULL, 'PAY-2001-B', 'success', '2026-12-01 07:04:00', '2026-12-01 07:05:00', NULL),
    (2003, 1001, 256000, 'qpay', 'inv-2001-fail', 'PAY-2001-FAIL', 'failed', '2026-12-01 07:01:00', '2026-12-01 07:01:00', NULL),
    (2004, 1002, 120000, 'qpay', 'inv-2002-a', 'PAY-2002-A', 'success', '2026-12-02 08:05:00', '2026-12-02 08:06:00', NULL),
    (2005, 1003, 45000, 'qpay', 'inv-2003-del', 'PAY-2003-DEL', 'success', '2026-12-02 09:05:00', '2026-12-02 09:06:00', NULL)`,
  `INSERT INTO public.ecom_vit_khaan_consumed_transaction (id, payment_number, fingerprint) VALUES
    (4001, 'PAY-2001-B', 'khan-fp-2001-b')`,
];

const seedScenarioDb = Effect.fn("Scenario02Test.seedScenarioDb")(function* seedScenarioDb() {
  const db = yield* Database;

  yield* db.insert(brands).values({
    id: EXISTING_BRAND_ID,
    name: "Nordic Synthetic",
    slug: "nordic-synthetic",
    createdAt: FIXED_DATE,
  });

  yield* db.insert(categories).values({
    id: EXISTING_CATEGORY_ID,
    name: "Vitamins",
    slug: "vitamins",
    position: 1,
    createdAt: FIXED_DATE,
  });

  yield* db.insert(products).values([
    {
      id: EXISTING_PRODUCT_ID,
      brandId: EXISTING_BRAND_ID,
      categoryId: EXISTING_CATEGORY_ID,
      line: "Magnesium Glycinate",
      potency: "400mg",
      count: 120,
      form: "capsule",
      name: "Magnesium Glycinate 120",
      nameMn: "Магни глицинат 120",
      slug: "magnesium-glycinate-120",
      price: 65_000,
      stock: 7,
      cost: null,
      weightGrams: 220,
      active: true,
      createdAt: FIXED_DATE,
    },
    {
      id: RENAMED_PRODUCT_ID,
      brandId: EXISTING_BRAND_ID,
      categoryId: EXISTING_CATEGORY_ID,
      line: "Vitamin D3+K2",
      potency: "5000 IU",
      count: 240,
      form: "softgel",
      name: "Vitamin D3 K2 240",
      nameMn: "Д3 К2 240",
      slug: "vitamin-d3-k2-240",
      price: 75_000,
      stock: 5,
      cost: null,
      weightGrams: null,
      active: true,
      createdAt: FIXED_DATE,
    },
  ]);

  yield* Effect.forEach(SETUP_LEGACY_DDL, (statement) => db.$client.unsafe(statement));
  yield* Effect.forEach(SEED_LEGACY_ROWS, (statement) => db.$client.unsafe(statement));
});

const withTestDb = <A, E>(effect: Effect.Effect<A, E, Database>) =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* runInTestDb() {
        const ctx = yield* Layer.build(testDatabase);
        const db = Context.get(ctx, Database);

        yield* seedScenarioDb().pipe(Effect.provideService(Database, db));

        return yield* effect.pipe(Effect.provideService(Database, db));
      }),
    ),
  );

describe("Scenario 02 — catalog reconciliation & legacy import parity (Postgres 17)", () => {
  it("audits missing SKUs, prioritizes heavy tubs for missing weights, and flags null costs", async () => {
    const gap = await withTestDb(auditCatalogGap());

    expect(gap.totalLegacy).toBe(5);
    expect(gap.activeLegacy).toBe(4);
    expect(gap.totalShop).toBe(2);

    expect(gap.missingSkus.map((item) => item.slug)).toEqual([
      "whey-protein-tub-2lb",
      "zinc-picolinate-60",
    ]);
    expect(gap.missingSkus.every((item) => item.hasCost === false)).toBe(true);
    expect(gap.missingSkus.every((item) => item.hasWeight === false)).toBe(true);

    expect(gap.slugRedirectsNeeded).toEqual([
      {
        legacyId: 502,
        legacySlug: "old-vitamin-d3-k2-240",
        targetSlug: "vitamin-d3-k2-240",
        targetProductId: RENAMED_PRODUCT_ID,
      },
    ]);

    expect(gap.missingWeights[0]?.slug).toBe("whey-protein-tub-2lb");
    expect(gap.missingWeights[0]?.priority).toBe("tub");
    expect(gap.missingWeights.map((item) => item.priority)).toEqual([
      "tub",
      "standard",
      "standard",
    ]);

    expect(gap.missingCosts).toHaveLength(4);
    expect(gap.missingCosts.every((item) => item.cost === null)).toBe(true);
  });

  it("reconciles missing SKUs with dryRun safety, null costs, and zero drift on double run", async () => {
    const result = await withTestDb(
      Effect.gen(function* testReconcile() {
        const db = yield* Database;
        const rows = yield* readLegacyCatalogFromDb();

        const dryRun = yield* reconcileCatalog(rows, { dryRun: true, actor: "ops-cli" });
        const countAfterDryRun = (yield* db.select().from(products)).length;

        const firstRun = yield* reconcileCatalog(rows, { dryRun: false, actor: "ops-cli" });
        const secondRun = yield* reconcileCatalog(rows, { dryRun: false, actor: "ops-cli" });

        const [existingMag] = yield* db
          .select()
          .from(products)
          .where(eq(products.id, EXISTING_PRODUCT_ID));

        const [whey] = yield* db
          .select()
          .from(products)
          .where(eq(products.slug, "whey-protein-tub-2lb"));

        const [redirect] = yield* db
          .select()
          .from(slugHistory)
          .where(eq(slugHistory.slug, "old-vitamin-d3-k2-240"));

        const gapAfter = yield* auditCatalogGap(rows);

        return {
          dryRun,
          countAfterDryRun,
          firstRun,
          secondRun,
          existingMag,
          whey,
          redirect,
          gapAfter,
        };
      }),
    );

    expect(result.dryRun.dryRun).toBe(true);
    expect(result.dryRun.productsInserted).toBe(2);
    expect(result.dryRun.slugRedirectsInserted).toBe(1);
    expect(result.dryRun.brandsCreated).toBe(1);
    expect(result.dryRun.categoriesCreated).toBe(1);
    expect(result.dryRun.inactiveSkipped).toBe(1);
    expect(result.countAfterDryRun).toBe(2);

    expect(result.firstRun).toEqual({
      dryRun: false,
      actor: "ops-cli",
      brandsCreated: 1,
      categoriesCreated: 1,
      productsInserted: 2,
      slugRedirectsInserted: 1,
      existingUntouched: 2,
      inactiveSkipped: 1,
    });

    expect(result.secondRun).toEqual({
      dryRun: false,
      actor: "ops-cli",
      brandsCreated: 0,
      categoriesCreated: 0,
      productsInserted: 0,
      slugRedirectsInserted: 0,
      existingUntouched: 4,
      inactiveSkipped: 1,
    });

    expect(result.existingMag?.stock).toBe(7);
    expect(result.whey?.cost).toBeNull();
    expect(result.whey?.weightGrams).toBeNull();
    expect(result.whey?.active).toBe(true);
    expect(result.redirect?.productId).toBe(RENAMED_PRODUCT_ID);

    expect(result.gapAfter.missingSkus).toHaveLength(0);
    expect(result.gapAfter.slugRedirectsNeeded).toHaveLength(0);
  });

  it("passes Scenario 02 double-import parity with exact counts and tugrik sums", async () => {
    const result = await withTestDb(
      Effect.gen(function* testScenario02() {
        const db = yield* Database;
        const rows = yield* readLegacyCatalogFromDb();

        const beforeReconcile = yield* importAndVerifyLegacySnapshot("scenario-02");

        yield* reconcileCatalog(rows, { dryRun: false, actor: "scenario-02" });

        const afterReconcileFirst = yield* importAndVerifyLegacySnapshot("scenario-02");
        const afterReconcileSecond = yield* importAndVerifyLegacySnapshot("scenario-02");
        const standaloneParity = yield* verifyLegacyParity();

        const orderCount = (yield* db.select().from(orders)).length;
        const paymentCount = (yield* db.select().from(payments)).length;
        const legacyLineCount = (yield* db.select().from(legacyOrderLines)).length;

        return {
          beforeReconcile,
          afterReconcileFirst,
          afterReconcileSecond,
          standaloneParity,
          orderCount,
          paymentCount,
          legacyLineCount,
        };
      }),
    );

    expect(result.beforeReconcile.parity.ok).toBe(true);
    expect(result.beforeReconcile.parity.legacyOrderLines.resolvedLines).toBe(1);
    expect(result.beforeReconcile.parity.legacyOrderLines.unresolvedLines).toBe(3);

    expect(result.afterReconcileFirst.importSummary.legacyLinesResolvedBackfill).toBe(3);
    expect(result.afterReconcileFirst.parity.ok).toBe(true);
    expect(result.afterReconcileFirst.parity.orders).toEqual({
      legacyCount: 2,
      shopCount: 2,
      countDiff: 0,
      legacyTotal: 376_000,
      shopTotal: 376_000,
      totalDiff: 0,
      ok: true,
    });
    expect(result.afterReconcileFirst.parity.payments).toEqual({
      legacyCount: 3,
      shopCount: 3,
      countDiff: 0,
      legacyTotal: 376_000,
      shopTotal: 376_000,
      totalDiff: 0,
      ok: true,
    });
    expect(result.afterReconcileFirst.parity.legacyOrderLines).toEqual({
      legacyCount: 4,
      shopCount: 4,
      countDiff: 0,
      legacyQty: 4,
      shopQty: 4,
      qtyDiff: 0,
      legacySubtotal: 370_000,
      shopSubtotal: 370_000,
      subtotalDiff: 0,
      resolvedLines: 4,
      unresolvedLines: 0,
      ok: true,
    });

    expect(result.afterReconcileSecond.importSummary).toEqual({
      actor: "scenario-02",
      customersInserted: 0,
      customersUpdated: 0,
      ordersInserted: 0,
      ordersUpdated: 0,
      paymentsInserted: 0,
      orderEventsInserted: 0,
      legacyLinesInserted: 0,
      legacyLinesResolvedBackfill: 0,
      resolvedLines: 4,
      unresolvedLines: 0,
    });
    expect(result.afterReconcileSecond.parity).toEqual(result.standaloneParity);
    expect(result.standaloneParity.ok).toBe(true);

    expect(result.orderCount).toBe(2);
    expect(result.paymentCount).toBe(3);
    expect(result.legacyLineCount).toBe(4);
  });
});
