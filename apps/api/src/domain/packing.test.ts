import { AmazonOrderNumber, IncompletePackingLines } from "@amerik/contracts";
import { listCustomersQuery, moveStock, schema } from "@amerik/db";
import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vite-plus/test";

import { CUSTOMER_ID, openTestShop, utcDate } from "../test-shop.ts";
import { listBrands, listCategories, saveBrand, saveCategory } from "./catalog.ts";
import { getCustomer } from "./customers.ts";
import { getOrder, listOrders } from "./inbox.ts";
import { cancelOrder, editOrder } from "./orders.ts";
import { nameProduct } from "./product-names.ts";
import { createProduct, getProduct, listProducts, updateProduct } from "./products.ts";
import { adjustStock, countStock } from "./stock.ts";
import { subscribeRestockWaitlist } from "./store.ts";
import { searchStoreProducts } from "./storefront.ts";
import { getBatch, importSupplierOrders, receiveBatch } from "./supply.ts";
import { listRestockWaitlist } from "./waitlist.ts";
import { handoffToCourier } from "./courier.ts";
import {
  flagPackingShortage,
  listPackingQueue,
  markOrderReadyToPack,
  setPackingTick,
} from "./packing.ts";

const {
  orderEvents,
  orderLines,
  outbox,
  packingTicks,
  products,
  restockWaitlists,
  storeConfig,
  supplierOrderLines,
} = schema;

describe("cross-midnight Postgres packing queue and ticks", () => {
  const shop = openTestShop();

  it("includes yesterday's paid order in cross-midnight queue ordered oldest-first", async () => {
    const productId = await shop.createProduct("pack-xm-1", { price: 40_000, stock: 10 });
    const line = { productId, quantity: 1, unitPrice: 40_000 };

    const today = await shop.insertOrder(
      { status: "paid", createdAt: utcDate("2025-12-21T06:53:20Z") },
      line,
    );

    const yesterday = await shop.insertOrder(
      { status: "paid", createdAt: utcDate("2025-12-20T03:06:40Z") },
      line,
    );

    const [config] = await shop.query((db) => db.select().from(storeConfig));
    const queue = await shop.run(listPackingQueue());

    expect(queue.config?.deliveryFee).toBe(config.deliveryFee);
    expect(queue.orders.map((order) => order.id)).toEqual([yesterday.orderId, today.orderId]);
  });

  it("deducts stock once on markOrderReadyToPack for COD and does not double-deduct on handoffToCourier", async () => {
    const productId = await shop.createProduct("pack-cod-once", { price: 45_000, stock: 6 });
    const { orderId } = await shop.insertOrder({ terms: "cod", source: "messenger_human" });

    expect(await shop.failureOf(markOrderReadyToPack(orderId, "mom"))).toBeInstanceOf(
      IncompletePackingLines,
    );
    await shop.query((db) =>
      db.insert(orderLines).values({ orderId, productId, quantity: 2, unitPrice: 45_000 }),
    );

    const ready = await shop.run(markOrderReadyToPack(orderId, "mom"));

    expect(ready.status).toBe("ready_to_pack");
    expect(ready.stockDeducted).toBe(true);
    expect(await shop.stockOf(productId)).toBe(4);

    const readyReplay = await shop.run(markOrderReadyToPack(orderId, "mom"));

    expect(readyReplay.idempotent).toBe(true);
    expect(readyReplay.stockDeducted).toBe(false);

    const events = await shop.query((db) =>
      db.select().from(orderEvents).where(eq(orderEvents.orderId, orderId)),
    );

    expect(events.map((event) => event.type)).toEqual(["ready_to_pack"]);

    const { total } = await shop.orderOf(orderId);
    await shop.run(editOrder({ orderId, phone: "99110022", address: "ХУД 5-р байр" }, "mom"));

    const contact = await shop.run(getOrder(orderId));

    expect(contact).toMatchObject({
      status: "ready_to_pack",
      customerPhone: "99110022",
      address: "ХУД 5-р байр",
      total,
    });
    expect(contact.lines.map((line) => line.quantity)).toEqual([2]);

    const more = await shop.run(editOrder({ orderId, lines: [{ productId, quantity: 3 }] }, "mom"));

    expect(more).toEqual({ status: "new", total: total + 45_000 });
    expect(await shop.run(getProduct(productId))).toMatchObject({ stock: 3, soldOnShelf: 1 });
    expect(await shop.run(countStock({ productId, counted: 4 }, "mom"))).toEqual({
      stock: 3,
      change: 0,
    });

    const rebagged = await shop.run(markOrderReadyToPack(orderId, "mom"));

    expect(rebagged).toMatchObject({ stockDeducted: false, idempotent: false });
    expect(await shop.stockOf(productId)).toBe(3);
    expect(await shop.run(adjustStock({ productId, change: 1 }, "mom"))).toEqual({ stock: 4 });

    const owing = await shop.run(listOrders({ queue: "owing" }));

    expect(owing.map((order) => order.id)).toContain(orderId);

    await shop.run(handoffToCourier([orderId], "mom"));
    expect(await shop.stockOf(productId)).toBe(4);
  });

  it("sends a bagged order back to be checked when its items change, with stock right throughout", async () => {
    const [kept, dropped, added] = [
      await shop.createProduct("rebag-kept", { price: 40_000, stock: 10 }),
      await shop.createProduct("rebag-dropped", { price: 30_000, stock: 10 }),
      await shop.createProduct("rebag-added", { price: 20_000, stock: 10 }),
    ];

    const { orderId } = await shop.insertOrder(
      { status: "paid" },
      { productId: kept, quantity: 2, unitPrice: 40_000 },
      { productId: dropped, quantity: 1, unitPrice: 30_000 },
    );

    const bag = (productId: typeof kept, pickedQty: number) =>
      shop.run(setPackingTick({ orderId, productId, pickedQty, bagged: true }, "mom"));

    const stocks = async () => [
      await shop.stockOf(kept),
      await shop.stockOf(dropped),
      await shop.stockOf(added),
    ];

    const queued = async () => {
      const { orders } = await shop.run(listPackingQueue());
      const order = orders.find((row) => row.id === orderId);

      return {
        status: order?.status,
        ticks: Object.fromEntries(
          (order?.lines ?? []).map(({ productId, tick }) => [
            productId,
            [tick?.pickedQty, tick?.bagged],
          ]),
        ),
      };
    };

    await bag(kept, 2);
    await bag(dropped, 1);
    await shop.run(markOrderReadyToPack(orderId, "mom"));
    expect(await stocks()).toEqual([8, 9, 10]);

    await shop.run(
      editOrder(
        {
          orderId,
          phone: "99110044",
          address: "СХД 2-р байр",
          lines: [
            { productId: kept, quantity: 2 },
            { productId: dropped, quantity: 1 },
          ],
        },
        "mom",
      ),
    );
    expect(await queued()).toEqual({
      status: "ready_to_pack",
      ticks: { [kept]: [2, true], [dropped]: [1, true] },
    });

    await shop.run(
      editOrder(
        {
          orderId,
          lines: [
            { productId: kept, quantity: 3 },
            { productId: added, quantity: 1 },
          ],
        },
        "mom",
      ),
    );
    expect(await queued()).toEqual({
      status: "paid",
      ticks: { [kept]: [2, false], [added]: [0, false] },
    });
    expect(await stocks()).toEqual([7, 10, 9]);
    expect(await shop.run(countStock({ productId: kept, counted: 8 }, "mom"))).toEqual({
      stock: 7,
      change: 0,
    });

    await bag(kept, 3);
    await shop.run(
      editOrder(
        {
          orderId,
          lines: [
            { productId: kept, quantity: 1 },
            { productId: dropped, quantity: 1 },
          ],
        },
        "mom",
      ),
    );
    expect(await queued()).toEqual({
      status: "paid",
      ticks: { [kept]: [1, false], [dropped]: [0, false] },
    });
    expect(await stocks()).toEqual([9, 9, 10]);

    await shop.run(markOrderReadyToPack(orderId, "mom"));
    expect(await stocks()).toEqual([9, 9, 10]);

    await shop.run(editOrder({ orderId, lines: [{ productId: kept, quantity: 2 }] }, "mom"));
    expect(await stocks()).toEqual([8, 10, 10]);
    await shop.run(cancelOrder(orderId, "mom"));
    expect(await stocks()).toEqual([10, 10, 10]);
  });

  it("keeps a single active subscription for a sold-out product", async () => {
    const productId = await shop.createProduct("waitlist", { price: 40_000, stock: 0 });
    const subscribe = subscribeRestockWaitlist({ productId, phone: "99110011" });

    await shop.run(subscribe);
    await shop.run(subscribe);
    expect(await shop.query((db) => db.select().from(restockWaitlists))).toHaveLength(1);
    await shop.query((db) =>
      db.update(products).set({ stock: 1 }).where(eq(products.id, productId)),
    );
    expect(await shop.failureOf(subscribe)).toBeDefined();
  });

  it("persists packing ticks and shortage flags + outbox row in Postgres", async () => {
    const productId = await shop.createProduct("pack-tick-1", { price: 50_000, stock: 3 });

    const { orderId } = await shop.insertOrder(
      { status: "paid" },
      { productId, quantity: 2, unitPrice: 50_000 },
    );

    await shop.run(setPackingTick({ orderId, productId, pickedQty: 1, bagged: false }, "mom"));

    const updatedTick = await shop.run(
      setPackingTick({ orderId, productId, pickedQty: 2, bagged: true }, "mom"),
    );

    expect(updatedTick?.pickedQty).toBe(2);
    expect(updatedTick?.bagged).toBe(true);

    const queue = await shop.run(listPackingQueue());
    const foundOrder = queue.orders.find((row) => row.id === orderId);

    expect(foundOrder?.lines[0]?.tick?.pickedQty).toBe(2);
    expect(foundOrder?.lines[0]?.tick?.bagged).toBe(true);

    const flag = flagPackingShortage({ orderId, productId, shortageQty: 1 }, "mom");
    await shop.run(flag);
    await shop.run(flag);

    const [tickRow] = await shop.query((db) =>
      db
        .select()
        .from(packingTicks)
        .where(and(eq(packingTicks.orderId, orderId), eq(packingTicks.productId, productId))),
    );

    expect(tickRow?.shortageQty).toBe(1);
    expect(tickRow?.shortageFlaggedAt).not.toBeNull();

    const shortageOutbox = await shop.query((db) =>
      db
        .select()
        .from(outbox)
        .where(eq(outbox.idempotencyKey, `packing_shortage:${orderId}:${productId}`)),
    );

    expect(shortageOutbox).toHaveLength(1);
    expect(shortageOutbox[0]?.kind).toBe("packing_shortage");
  });

  it("updates product without overwriting stock, runs pg_trgm MN/EN search, and serves admin views", async () => {
    const primaryId = await shop.createProduct("mag-primary", { price: 65_000, stock: 7 });
    const twinId = await shop.createProduct("mag-twin", { price: 75_000, stock: 3 });

    const label = {
      servingSize: "2 Capsules",
      facts: [{ name: "Magnesium", amount: "400 mg", dailyValue: "95%" }],
      otherIngredients: [],
      allergens: [],
      freeOf: [],
      suggestedUse: null,
      warnings: null,
      certifications: [],
      source: "https://example.com/magnesium",
    };

    await shop.run(
      updateProduct({
        productId: primaryId,
        label,
        name: "Magnesium Glycinate 400mg",
        nameMn: "Магни Глицинат 400мг",
        brand: "Test Brand",
        category: "test-category",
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
      }),
    );

    const detail = await shop.run(getProduct(primaryId));
    expect(detail.stock).toBe(7);
    expect(detail.weightGrams).toBe(180);
    expect(detail.label).toEqual(label);
    expect(detail.categorySlug).toBe("test-category");
    expect(detail.twinProductIds).toEqual([twinId]);

    const mnResults = await shop.run(searchStoreProducts("магни"));
    expect(mnResults.some((row) => row.id === primaryId)).toBe(true);

    const typoResults = await shop.run(searchStoreProducts("magnezium"));
    expect(typoResults.some((row) => row.id === primaryId)).toBe(true);

    const { saved } = await shop.run(
      nameProduct({ productId: primaryId, names: ["blue lid big one", "магни"] }, "ops-cli"),
    );

    expect(saved).toEqual(["blue lid big one"]);

    const namedResults = await shop.run(searchStoreProducts("Big one blue lid"));
    expect(namedResults.map((row) => row.id)).toEqual([primaryId]);

    await shop.run(nameProduct({ productId: primaryId, names: [] }, "ops-cli"));
    expect(await shop.run(searchStoreProducts("blue lid big one"))).toEqual([]);

    const customersFound = await shop.run(listCustomersQuery({ query: "9944" }));
    expect(customersFound.some((row) => row.id === CUSTOMER_ID)).toBe(true);

    const customerDetail = await shop.run(getCustomer(CUSTOMER_ID));
    expect(customerDetail.id).toBe(CUSTOMER_ID);
    expect(customerDetail.orders.length).toBeGreaterThanOrEqual(1);

    const createdBrandId = await shop.run(saveBrand({ name: "NOW Foods Test", logo: null }));
    const brandList = await shop.run(listBrands());
    expect(brandList.some((row) => row.id === createdBrandId)).toBe(true);

    const createdCategoryId = await shop.run(saveCategory({ name: "Vitamins Test", position: 10 }));
    const categoryList = await shop.run(listCategories());
    expect(categoryList.some((row) => row.id === createdCategoryId)).toBe(true);

    const waitlistActive = await shop.run(listRestockWaitlist({ filter: "active" }));
    expect(waitlistActive.length).toBeGreaterThanOrEqual(1);
    expect(waitlistActive.every((row) => row.notifiedAt === null)).toBe(true);

    const waitlistNotified = await shop.run(listRestockWaitlist({ filter: "notified" }));
    expect(waitlistNotified).toHaveLength(0);
  });

  it("takes sold bottles that are still on the shelf off a count", async () => {
    const productId = await shop.createProduct("count-sold", { price: 40_000, stock: 7 });
    const count = (counted: number) => shop.run(countStock({ productId, counted }, "mom"));

    const prepaid = await shop.insertOrder(
      { status: "paid", stockDeductedAt: utcDate("2025-12-21T06:53:20Z") },
      { productId, quantity: 3, unitPrice: 40_000 },
    );

    const payLater = await shop.insertOrder(
      { terms: "cod", source: "messenger_human" },
      { productId, quantity: 2, unitPrice: 40_000 },
    );

    const prefilled = async () => {
      const listed = (await shop.run(listProducts())).find((product) => product.id === productId);
      const { stock, soldOnShelf } = await shop.run(getProduct(productId));
      expect(listed).toMatchObject({ stock, soldOnShelf });

      return (stock ?? 0) + soldOnShelf;
    };

    expect(await prefilled()).toBe(10);
    expect(await count(10)).toEqual({ stock: 7, change: 0 });
    expect(await count(12)).toEqual({ stock: 9, change: 2 });
    expect(await prefilled()).toBe(12);
    expect(await count(10)).toEqual({ stock: 7, change: -2 });

    await shop.run(markOrderReadyToPack(payLater.orderId, "mom"));
    expect(await shop.stockOf(productId)).toBe(5);
    expect(await count(8)).toEqual({ stock: 5, change: 0 });

    await shop.run(
      setPackingTick({ orderId: prepaid.orderId, productId, pickedQty: 2, bagged: false }, "mom"),
    );
    expect(await prefilled()).toBe(6);
    expect(await count(6)).toEqual({ stock: 5, change: 0 });

    await shop.run(markOrderReadyToPack(prepaid.orderId, "mom"));
    expect(await count(5)).toEqual({ stock: 5, change: 0 });

    await shop.run(cancelOrder(prepaid.orderId, "mom"));
    expect(await shop.stockOf(productId)).toBe(8);

    expect(await shop.run(adjustStock({ productId, change: -1 }, "mom"))).toEqual({ stock: 7 });
    expect(await shop.run(adjustStock({ productId, change: -9 }, "mom"))).toEqual({ stock: 0 });
  });

  it("texts the waitlist when a count or a + finds a sold-out product", async () => {
    const productId = await shop.createProduct("count-restock", { price: 40_000, stock: 0 });
    const steppedId = await shop.createProduct("step-restock", { price: 40_000, stock: 0 });

    await shop.run(subscribeRestockWaitlist({ productId, phone: "99110022" }));
    await shop.run(countStock({ productId, counted: 5 }, "mom"));
    await shop.run(countStock({ productId, counted: 6 }, "mom"));

    await shop.run(subscribeRestockWaitlist({ productId: steppedId, phone: "99110033" }));
    await shop.run(adjustStock({ productId: steppedId, change: 1 }, "mom"));
    await shop.run(adjustStock({ productId: steppedId, change: 1 }, "mom"));

    const texts = await shop.query((db) =>
      db.select().from(outbox).where(eq(outbox.kind, "restock_waitlist")),
    );

    expect(texts.map((row) => row.payload)).toHaveLength(2);
    expect(texts.map((row) => row.payload)).toMatchObject(
      expect.arrayContaining([
        expect.objectContaining({ productId, contact: "99110022" }),
        expect.objectContaining({ productId: steppedId, contact: "99110033" }),
      ]),
    );
  });

  it("shares one freight bill by weight over every Amazon order in the batch", async () => {
    const lightId = await shop.createProduct("freight-light", {
      price: 90_000,
      stock: 0,
      asin: "B0LIGHT001",
      weightGrams: 100,
    });

    const heavyId = await shop.createProduct("freight-heavy", {
      price: 90_000,
      stock: 0,
      asin: "B0HEAVY001",
    });

    const order = (number: string, orderedOn: string, asin: string, qty: number) => ({
      number: AmazonOrderNumber.make(number),
      orderedOn,
      totalCents: qty * 1000,
      items: [{ asin, title: asin, qty }] as const,
    });

    await shop.run(
      importSupplierOrders([
        order("111-0000000-0000001", "2025-12-01", "B0LIGHT001", 5),
        order("111-0000000-0000002", "2025-12-02", "B0LIGHT001", 5),
        order("111-0000000-0000003", "2025-12-02", "B0HEAVY001", 10),
      ]),
    );

    const costOf = async (productId: typeof lightId) =>
      (await shop.query((db) => db.select().from(products).where(eq(products.id, productId))))[0]
        .cost;

    const arrival = { batch: "2025-12-01", received: 10, fxRate: 3500, shippingUsdCents: 10_000 };

    await shop.run(receiveBatch({ ...arrival, productId: lightId }, "owner"));
    expect(await costOf(lightId)).toBe(30_000);

    await shop.run(receiveBatch({ ...arrival, productId: heavyId, weightGrams: 300 }, "owner"));

    const lines = await shop.query((db) => db.select().from(supplierOrderLines));
    const goodsTugrik = (20 * 1000 * 3500) / 100;

    const freightTugrik =
      lines.reduce((sum, line) => sum + (line.landedCostTugrik ?? 0) * line.qty, 0) - goodsTugrik;

    expect([await costOf(lightId), await costOf(heavyId)]).toEqual([43_750, 61_250]);
    expect(freightTugrik).toBe(350_000);
    expect((await shop.run(getBatch("2025-12-01"))).shippingUsdCents).toBe(10_000);
  });

  it("alerts once per crossing below zero", async () => {
    const productId = await shop.createProduct("oversold-once", { price: 40_000, stock: 2 });

    const move = (change: number, reason: "sale" | "cancel" | "edit") =>
      shop.run(moveStock({ productId, change, reason, actor: "mom" }));

    const alerts = async () =>
      (await shop.query((db) => db.select().from(outbox).where(eq(outbox.kind, "oversold"))))
        .length;

    await move(-2, "sale");
    expect(await alerts()).toBe(0);

    await move(-1, "sale");
    await move(-3, "sale");
    await move(1, "cancel");
    expect(await alerts()).toBe(1);

    await move(3, "edit");
    await move(-1, "sale");
    expect(await alerts()).toBe(2);
  });

  it("counts ordered units as sold, leaving out cancelled and unpaid orders", async () => {
    const productId = await shop.createProduct("sold-units", { price: 40_000, stock: 20 });
    const units = (quantity: number) => ({ productId, quantity, unitPrice: 40_000 });

    await shop.insertOrder({ status: "delivered" }, units(4));
    await shop.insertOrder({ status: "new", terms: "cod" }, units(3));
    await shop.insertOrder({ status: "cancelled" }, units(5));
    await shop.insertOrder({ status: "new", terms: "prepay" }, units(6));

    const now = "2025-12-22T00:00:00Z";
    const listed = (await shop.run(listProducts(), now)).find(({ id }) => id === productId);

    expect(listed?.sold30).toBe(7);
    expect((await shop.run(getProduct(productId), now)).sold30).toBe(7);
  });

  it("gives Cyrillic names a Latin address and leaves Latin names as they were", async () => {
    const slugOf = async (brand: string, name: string) => {
      const id = await shop.run(
        createProduct(
          {
            brand,
            line: name,
            name,
            nameMn: name,
            category: "test-category",
            potency: null,
            count: 60,
            form: "capsule",
            flavor: null,
            base: null,
            description: null,
            images: [],
            asin: null,
            gtin: null,
            servingSize: null,
            servings: null,
            dailyUnits: null,
            label: null,
            price: 40_000,
            stock: 0,
          },
          "mom",
        ),
      );

      const [product] = await shop.query((db) =>
        db.select().from(products).where(eq(products.id, id)),
      );

      return product.slug;
    };

    expect(await slugOf("Монгол Брэнд", "Чацаргана тос")).toBe("mongol-brend-chatsargana-tos");
    expect(await slugOf("Test Brand", "Магни 5,000 mg")).toBe("test-brand-magni-5-000-mg");
    expect(await slugOf("Test Brand", "Vitamin D3™ 5,000 IU (½ size)")).toBe(
      "test-brand-vitamin-d3-5-000-iu-size",
    );
  });
});
