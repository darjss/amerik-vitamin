import { BrandId, CategoryId, CustomerId, newId, OrderId, ProductId } from "@amerik/contracts";
import { Database, listCustomersQuery, schema } from "@amerik/db";
import { testDatabase } from "@amerik/db/testing";
import { and, eq } from "drizzle-orm";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Scope from "effect/Scope";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { listBrands, listCategories, saveBrand, saveCategory } from "./catalog.ts";
import { getCustomer } from "./customers.ts";
import { getProduct, updateProduct } from "./products.ts";
import { subscribeRestockWaitlist } from "./store.ts";
import { searchStoreProducts } from "./storefront.ts";
import { listRestockWaitlist } from "./waitlist.ts";
import { handoffToCourier } from "./courier.ts";
import {
  flagPackingShortage,
  listPackingQueue,
  markOrderReadyToPack,
  setPackingTick,
} from "./packing.ts";

const { brands, categories, customers, orderLines, orders, outbox, products, storeConfig } = schema;

const { packingTicks } = schema;

const YESTERDAY_MS = 1_766_200_000_000;

const TODAY_MS = 1_766_300_000_000;

const YESTERDAY_DATE = DateTime.toDateUtc(DateTime.makeUnsafe(YESTERDAY_MS));

const TODAY_DATE = DateTime.toDateUtc(DateTime.makeUnsafe(TODAY_MS));

describe("cross-midnight Postgres packing queue and ticks", () => {
  let scope: Scope.Closeable;
  let db: typeof Database.Service;
  let dbLayer: Layer.Layer<Database>;
  let feeFromConfig: number;
  let customerId: CustomerId;
  let brandId: BrandId;
  let categoryId: CategoryId;

  const createProduct = async (slug: string, stock: number, price: number) => {
    const productId = await Effect.runPromise(newId(ProductId));

    await Effect.runPromise(
      db.insert(products).values({
        id: productId,
        brandId,
        categoryId,
        line: slug,
        count: 120,
        form: "softgel",
        name: `Packing ${slug}`,
        nameMn: `Савлах ${slug}`,
        slug,
        price,
        stock,
        cost: 25_000,
        createdAt: TODAY_DATE,
      }),
    );

    return productId;
  };

  beforeAll(async () => {
    scope = await Effect.runPromise(Scope.make());

    const context = await Effect.runPromise(Layer.buildWithScope(testDatabase, scope));

    db = Context.get(context, Database);
    dbLayer = Layer.succeed(Database, db);

    const [configRow] = await Effect.runPromise(
      db
        .select({ deliveryFee: storeConfig.deliveryFee })
        .from(storeConfig)
        .where(eq(storeConfig.id, 1)),
    );

    feeFromConfig = configRow.deliveryFee;

    customerId = await Effect.runPromise(newId(CustomerId));
    brandId = await Effect.runPromise(newId(BrandId));
    categoryId = await Effect.runPromise(newId(CategoryId));

    await Effect.runPromise(
      db.insert(customers).values({
        id: customerId,
        phone: "99445566",
        name: "Саран",
        address: "БГД 3-р хороолол",
        createdAt: YESTERDAY_DATE,
      }),
    );

    await Effect.runPromise(
      db.insert(brands).values({
        id: brandId,
        name: "Packing Test Brand",
        slug: "packing-test-brand",
        createdAt: YESTERDAY_DATE,
      }),
    );

    await Effect.runPromise(
      db.insert(categories).values({
        id: categoryId,
        name: "Packing Test Category",
        slug: "packing-test-category",
        position: 1,
        createdAt: YESTERDAY_DATE,
      }),
    );
  });

  afterAll(async () => {
    await Effect.runPromise(Scope.close(scope, Exit.void));
  });

  it("includes yesterday's paid order in cross-midnight queue ordered oldest-first", async () => {
    const productId = await createProduct("pack-xm-1", 10, 40_000);
    const yesterdayOrderId = await Effect.runPromise(newId(OrderId));
    const todayOrderId = await Effect.runPromise(newId(OrderId));

    await Effect.runPromise(
      db.insert(orders).values([
        {
          id: yesterdayOrderId,
          customerId,
          status: "paid",
          terms: "prepay",
          source: "web",
          fulfillment: "courier",
          address: "БГД 3-р хороолол",
          deliveryFee: feeFromConfig,
          total: 40_000 + feeFromConfig,
          createdAt: YESTERDAY_DATE,
        },
        {
          id: todayOrderId,
          customerId,
          status: "paid",
          terms: "prepay",
          source: "web",
          fulfillment: "courier",
          address: "БГД 4-р хороолол",
          deliveryFee: feeFromConfig,
          total: 40_000 + feeFromConfig,
          createdAt: TODAY_DATE,
        },
      ]),
    );

    await Effect.runPromise(
      db.insert(orderLines).values([
        { orderId: yesterdayOrderId, productId, quantity: 1, unitPrice: 40_000 },
        { orderId: todayOrderId, productId, quantity: 1, unitPrice: 40_000 },
      ]),
    );

    const queue = await Effect.runPromise(listPackingQueue().pipe(Effect.provide(dbLayer)));

    expect(queue.config?.deliveryFee).toBe(feeFromConfig);
    expect(queue.orders.map((order) => order.id)).toEqual([yesterdayOrderId, todayOrderId]);
  });

  it("deducts stock once on markOrderReadyToPack for COD and does not double-deduct on handoffToCourier", async () => {
    const productId = await createProduct("pack-cod-once", 6, 45_000);
    const orderId = await Effect.runPromise(newId(OrderId));

    await Effect.runPromise(
      db.insert(orders).values({
        id: orderId,
        customerId,
        status: "new",
        terms: "cod",
        source: "messenger_human",
        fulfillment: "courier",
        address: "ЧД 5-р хороо",
        deliveryFee: feeFromConfig,
        total: 90_000 + feeFromConfig,
        createdAt: TODAY_DATE,
      }),
    );

    const empty = await Effect.runPromiseExit(
      markOrderReadyToPack(orderId, "mom").pipe(Effect.provide(dbLayer)),
    );

    expect(Exit.isFailure(empty) ? String(empty.cause) : "").toContain("IncompletePackingLines");
    await Effect.runPromise(
      db.insert(orderLines).values({
        orderId,
        productId,
        quantity: 2,
        unitPrice: 45_000,
      }),
    );

    const ready = await Effect.runPromise(
      markOrderReadyToPack(orderId, "mom").pipe(Effect.provide(dbLayer)),
    );

    expect(ready.status).toBe("ready_to_pack");
    expect(ready.stockDeducted).toBe(true);

    const [stockAfterReady] = await Effect.runPromise(
      db.select({ stock: products.stock }).from(products).where(eq(products.id, productId)),
    );

    expect(stockAfterReady?.stock).toBe(4);

    const readyReplay = await Effect.runPromise(
      markOrderReadyToPack(orderId, "mom").pipe(Effect.provide(dbLayer)),
    );

    expect(readyReplay.idempotent).toBe(true);
    expect(readyReplay.stockDeducted).toBe(false);

    const events = await Effect.runPromise(
      db.select().from(schema.orderEvents).where(eq(schema.orderEvents.orderId, orderId)),
    );

    expect(events.map((event) => event.type)).toEqual(["ready_to_pack"]);

    await Effect.runPromise(handoffToCourier([orderId], "mom").pipe(Effect.provide(dbLayer)));

    const [stockAfterHandoff] = await Effect.runPromise(
      db.select({ stock: products.stock }).from(products).where(eq(products.id, productId)),
    );

    expect(stockAfterHandoff?.stock).toBe(4);
  });

  it("keeps a single active subscription for a sold-out product", async () => {
    const productId = await createProduct("waitlist", 0, 40_000);

    const subscribe = subscribeRestockWaitlist({ productId, phone: "99110011" }).pipe(
      Effect.provideService(Database, db),
    );

    await Effect.runPromise(subscribe);
    await Effect.runPromise(subscribe);
    expect(await Effect.runPromise(db.select().from(schema.restockWaitlists))).toHaveLength(1);
    await Effect.runPromise(
      db.update(products).set({ stock: 1 }).where(eq(products.id, productId)),
    );
    expect(Exit.isFailure(await Effect.runPromiseExit(subscribe))).toBe(true);
  });

  it("persists packing ticks and shortage flags + outbox row in Postgres", async () => {
    const productId = await createProduct("pack-tick-1", 3, 50_000);
    const orderId = await Effect.runPromise(newId(OrderId));

    await Effect.runPromise(
      db.insert(orders).values({
        id: orderId,
        customerId,
        status: "paid",
        terms: "prepay",
        source: "web",
        fulfillment: "courier",
        address: "СБД 2-р хороо",
        deliveryFee: feeFromConfig,
        total: 100_000 + feeFromConfig,
        createdAt: TODAY_DATE,
      }),
    );

    await Effect.runPromise(
      db.insert(orderLines).values({
        orderId,
        productId,
        quantity: 2,
        unitPrice: 50_000,
      }),
    );

    await Effect.runPromise(
      setPackingTick({ orderId, productId, pickedQty: 1, bagged: false }, "mom").pipe(
        Effect.provide(dbLayer),
      ),
    );

    const updatedTick = await Effect.runPromise(
      setPackingTick({ orderId, productId, pickedQty: 2, bagged: true }, "mom").pipe(
        Effect.provide(dbLayer),
      ),
    );

    expect(updatedTick?.pickedQty).toBe(2);
    expect(updatedTick?.bagged).toBe(true);

    const queue = await Effect.runPromise(listPackingQueue().pipe(Effect.provide(dbLayer)));
    const foundOrder = queue.orders.find((row) => row.id === orderId);

    expect(foundOrder?.lines[0]?.tick?.pickedQty).toBe(2);
    expect(foundOrder?.lines[0]?.tick?.bagged).toBe(true);

    await Effect.runPromise(
      flagPackingShortage({ orderId, productId, shortageQty: 1 }, "mom").pipe(
        Effect.provide(dbLayer),
      ),
    );

    await Effect.runPromise(
      flagPackingShortage({ orderId, productId, shortageQty: 1 }, "mom").pipe(
        Effect.provide(dbLayer),
      ),
    );

    const [tickRow] = await Effect.runPromise(
      db
        .select()
        .from(packingTicks)
        .where(and(eq(packingTicks.orderId, orderId), eq(packingTicks.productId, productId))),
    );

    expect(tickRow?.shortageQty).toBe(1);
    expect(tickRow?.shortageFlaggedAt).not.toBeNull();

    const shortageOutbox = await Effect.runPromise(
      db
        .select()
        .from(outbox)
        .where(eq(outbox.idempotencyKey, `packing_shortage:${orderId}:${productId}`)),
    );

    expect(shortageOutbox).toHaveLength(1);
    expect(shortageOutbox[0]?.kind).toBe("packing_shortage");
  });

  it("updates product without overwriting stock, runs pg_trgm MN/EN search, and serves admin views", async () => {
    const primaryId = await createProduct("mag-primary", 7, 65_000);
    const twinId = await createProduct("mag-twin", 3, 75_000);

    await Effect.runPromise(
      updateProduct({
        productId: primaryId,
        name: "Magnesium Glycinate 400mg",
        nameMn: "Магни Глицинат 400мг",
        brand: "Packing Test Brand",
        category: "packing-test-category",
        potency: "400mg",
        count: 120,
        form: "capsule",
        flavor: null,
        base: null,
        description: "Test magnesium description",
        images: ["https://img.amerikvitamin.mn/mag.jpg"],
        weightGrams: 180,
        gtin: null,
        asin: null,
        servingSize: 2,
        servings: 60,
        dailyUnits: 2,
        active: true,
        twinProductIds: [twinId],
      }).pipe(Effect.provide(dbLayer)),
    );

    const detail = await Effect.runPromise(getProduct(primaryId).pipe(Effect.provide(dbLayer)));
    expect(detail.stock).toBe(7);
    expect(detail.weightGrams).toBe(180);
    expect(detail.categorySlug).toBe("packing-test-category");
    expect(detail.twinProductIds).toEqual([twinId]);

    const mnResults = await Effect.runPromise(
      searchStoreProducts("магни").pipe(Effect.provide(dbLayer)),
    );

    expect(mnResults.some((row) => row.id === primaryId)).toBe(true);

    const typoResults = await Effect.runPromise(
      searchStoreProducts("magnezium").pipe(Effect.provide(dbLayer)),
    );

    expect(typoResults.some((row) => row.id === primaryId)).toBe(true);

    const customersFound = await Effect.runPromise(
      listCustomersQuery({ query: "9944" }).pipe(Effect.provide(dbLayer)),
    );

    expect(customersFound.some((row) => row.id === customerId)).toBe(true);

    const customerDetail = await Effect.runPromise(
      getCustomer(customerId).pipe(Effect.provide(dbLayer)),
    );

    expect(customerDetail.id).toBe(customerId);
    expect(customerDetail.orders.length).toBeGreaterThanOrEqual(1);

    const createdBrandId = await Effect.runPromise(
      saveBrand({ name: "NOW Foods Test", logo: null }).pipe(Effect.provide(dbLayer)),
    );

    const brandList = await Effect.runPromise(listBrands().pipe(Effect.provide(dbLayer)));
    expect(brandList.some((row) => row.id === createdBrandId)).toBe(true);

    const createdCategoryId = await Effect.runPromise(
      saveCategory({ name: "Vitamins Test", position: 10 }).pipe(Effect.provide(dbLayer)),
    );

    const categoryList = await Effect.runPromise(listCategories().pipe(Effect.provide(dbLayer)));
    expect(categoryList.some((row) => row.id === createdCategoryId)).toBe(true);

    const waitlistActive = await Effect.runPromise(
      listRestockWaitlist({ filter: "active" }).pipe(Effect.provide(dbLayer)),
    );

    expect(waitlistActive.length).toBeGreaterThanOrEqual(1);
    expect(waitlistActive.every((row) => row.notifiedAt === null)).toBe(true);

    const waitlistNotified = await Effect.runPromise(
      listRestockWaitlist({ filter: "notified" }).pipe(Effect.provide(dbLayer)),
    );

    expect(waitlistNotified).toHaveLength(0);
  });
});
