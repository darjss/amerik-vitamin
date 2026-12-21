import {
  BrandId,
  CategoryId,
  DeliveryDispatchId,
  KhanBankCreditId,
  LegacyOrderLineId,
  newId,
  OrderId,
  OutboxId,
  PaymentId,
  ProductId,
  RestockWaitlistId,
} from "@amerik/contracts";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Scope from "effect/Scope";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { Database } from "./database.ts";
import { brands, categories, orders, outbox, payments, products, storeConfig } from "./schema.ts";
import {
  deliveryDispatches,
  khanBankCredits,
  legacyOrderLines,
  restockWaitlists,
} from "./schema-v22.ts";
import { testDatabase } from "./testing.ts";

const FIXED_NOW = new Date("2026-12-21T00:00:00.000Z");

describe("schema v2.2 Postgres 17 constraints", () => {
  let scope: Scope.Closeable;
  let db: typeof Database.Service;
  let brandId: BrandId;
  let categoryId: CategoryId;
  let productId: ProductId;
  let orderId: OrderId;

  beforeAll(async () => {
    scope = await Effect.runPromise(Scope.make());

    const context = await Effect.runPromise(Layer.buildWithScope(testDatabase, scope));

    db = Context.get(context, Database);

    brandId = await Effect.runPromise(newId(BrandId));
    categoryId = await Effect.runPromise(newId(CategoryId));
    productId = await Effect.runPromise(newId(ProductId));
    orderId = await Effect.runPromise(newId(OrderId));

    await Effect.runPromise(
      db.insert(brands).values({
        id: brandId,
        name: "Test Brand",
        slug: "test-brand",
        createdAt: FIXED_NOW,
      }),
    );

    await Effect.runPromise(
      db.insert(categories).values({
        id: categoryId,
        name: "Test Category",
        slug: "test-category",
        position: 1,
        createdAt: FIXED_NOW,
      }),
    );

    await Effect.runPromise(
      db.insert(products).values({
        id: productId,
        brandId,
        categoryId,
        line: "Magnesium",
        count: 90,
        form: "capsule",
        name: "Magnesium Glycinate 90",
        nameMn: "Магни глицинат 90",
        slug: "magnesium-glycinate-90",
        price: 55000,
        weightGrams: null,
        createdAt: FIXED_NOW,
      }),
    );

    await Effect.runPromise(
      db.insert(orders).values({
        id: orderId,
        status: "new",
        terms: "prepay",
        source: "web",
        fulfillment: "courier",
        deliveryFee: 7000,
        total: 62000,
        legacyNumber: "AU-1001",
        createdAt: FIXED_NOW,
      }),
    );
  });

  afterAll(async () => {
    await Effect.runPromise(Scope.close(scope, Exit.void));
  });

  it("seeds singleton shop.store_config and rejects a second row", async () => {
    const rows = await Effect.runPromise(db.select().from(storeConfig));

    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe(1);
    expect(rows[0]?.deliveryFee).toBe(7000);
    expect(rows[0]?.cutoffHourUb).toBe(13);
    expect(rows[0]?.cutoffMinuteUb).toBe(0);
    expect(rows[0]?.khanAccount).toBe("7435");

    const dupExit = await Effect.runPromiseExit(
      db.insert(storeConfig).values({
        id: 2,
        deliveryFee: 7000,
        cutoffHourUb: 13,
        cutoffMinuteUb: 0,
        khanAccount: "7435",
        updatedAt: FIXED_NOW,
      }),
    );

    expect(dupExit._tag).toBe("Failure");
  });

  it("rejects weight_grams = 0 and negative values, accepts NULL and positive", async () => {
    const validId = await Effect.runPromise(newId(ProductId));

    const validExit = await Effect.runPromiseExit(
      db.insert(products).values({
        id: validId,
        brandId,
        categoryId,
        line: "Omega",
        count: 60,
        form: "softgel",
        name: "Omega 3 60",
        nameMn: "Омега 3 60",
        slug: "omega-3-60",
        price: 45000,
        weightGrams: 450,
        createdAt: FIXED_NOW,
      }),
    );

    expect(validExit._tag).toBe("Success");

    const zeroId = await Effect.runPromise(newId(ProductId));

    const zeroExit = await Effect.runPromiseExit(
      db.insert(products).values({
        id: zeroId,
        brandId,
        categoryId,
        line: "Zinc",
        count: 60,
        form: "tablet",
        name: "Zinc Zero",
        nameMn: "Цайр 0",
        slug: "zinc-zero",
        price: 30000,
        weightGrams: 0,
        createdAt: FIXED_NOW,
      }),
    );

    expect(zeroExit._tag).toBe("Failure");

    const negId = await Effect.runPromise(newId(ProductId));

    const negExit = await Effect.runPromiseExit(
      db.insert(products).values({
        id: negId,
        brandId,
        categoryId,
        line: "Iron",
        count: 60,
        form: "tablet",
        name: "Iron Neg",
        nameMn: "Төмөр -10",
        slug: "iron-neg",
        price: 30000,
        weightGrams: -10,
        createdAt: FIXED_NOW,
      }),
    );

    expect(negExit._tag).toBe("Failure");
  });

  it("rejects duplicate khan_bank_credits.sha256", async () => {
    const id1 = await Effect.runPromise(newId(KhanBankCreditId));
    const id2 = await Effect.runPromise(newId(KhanBankCreditId));

    await Effect.runPromise(
      db.insert(khanBankCredits).values({
        id: id1,
        sha256: "abc123dup",
        account: "7435",
        amount: 62000,
        description: "10001",
        rawSms: "Orlogo 62000 MNT",
        happenedAt: FIXED_NOW,
        receivedAt: FIXED_NOW,
      }),
    );

    const dupExit = await Effect.runPromiseExit(
      db.insert(khanBankCredits).values({
        id: id2,
        sha256: "abc123dup",
        account: "7435",
        amount: 62000,
        description: "10001",
        rawSms: "Orlogo 62000 MNT",
        happenedAt: FIXED_NOW,
        receivedAt: FIXED_NOW,
      }),
    );

    expect(dupExit._tag).toBe("Failure");
  });

  it("enforces delivery_dispatches uniqueness and TU get_money = 0", async () => {
    const id1 = await Effect.runPromise(newId(DeliveryDispatchId));
    const idDup = await Effect.runPromise(newId(DeliveryDispatchId));
    const idTuCash = await Effect.runPromise(newId(DeliveryDispatchId));
    const idLocalCod = await Effect.runPromise(newId(DeliveryDispatchId));

    await Effect.runPromise(
      db.insert(deliveryDispatches).values({
        id: id1,
        orderId,
        provider: "tu_delivery",
        fingerprint: "fp-1",
        getMoney: 0,
        status: "pending",
        createdAt: FIXED_NOW,
      }),
    );

    const dupExit = await Effect.runPromiseExit(
      db.insert(deliveryDispatches).values({
        id: idDup,
        orderId,
        provider: "tu_delivery",
        fingerprint: "fp-1",
        getMoney: 0,
        status: "pending",
        createdAt: FIXED_NOW,
      }),
    );

    expect(dupExit._tag).toBe("Failure");

    const tuCashExit = await Effect.runPromiseExit(
      db.insert(deliveryDispatches).values({
        id: idTuCash,
        orderId,
        provider: "tu_delivery",
        fingerprint: "fp-tu-cash",
        getMoney: 62000,
        status: "pending",
        createdAt: FIXED_NOW,
      }),
    );

    expect(tuCashExit._tag).toBe("Failure");

    const localCodExit = await Effect.runPromiseExit(
      db.insert(deliveryDispatches).values({
        id: idLocalCod,
        orderId,
        provider: "local_courier",
        fingerprint: "fp-local-cod",
        getMoney: 62000,
        status: "pending",
        createdAt: FIXED_NOW,
      }),
    );

    expect(localCodExit._tag).toBe("Success");
  });

  it("allows two payments with distinct legacy_number on one order and nullable product_id on legacy_order_lines", async () => {
    const p1 = await Effect.runPromise(newId(PaymentId));
    const p2 = await Effect.runPromise(newId(PaymentId));

    const payExit = await Effect.runPromiseExit(
      db.insert(payments).values([
        {
          id: p1,
          orderId,
          amount: 30000,
          method: "transfer",
          actor: "import",
          legacyNumber: "PAY-1001-A",
          createdAt: FIXED_NOW,
        },
        {
          id: p2,
          orderId,
          amount: 32000,
          method: "transfer",
          actor: "import",
          legacyNumber: "PAY-1001-B",
          createdAt: FIXED_NOW,
        },
      ]),
    );

    expect(payExit._tag).toBe("Success");

    const lineId = await Effect.runPromise(newId(LegacyOrderLineId));

    const lineExit = await Effect.runPromiseExit(
      db.insert(legacyOrderLines).values({
        id: lineId,
        legacyOrderNumber: "AU-1001",
        orderId,
        legacySlug: "unmatched-old-slug",
        productId: null,
        quantity: 1,
        unitPrice: 55000,
        unitCost: null,
        importedAt: FIXED_NOW,
      }),
    );

    expect(lineExit._tag).toBe("Success");
  });

  it("enforces outbox.idempotency_key uniqueness and restock_waitlists partial uniqueness", async () => {
    const o1 = await Effect.runPromise(newId(OutboxId));
    const o2 = await Effect.runPromise(newId(OutboxId));

    await Effect.runPromise(
      db.insert(outbox).values({
        id: o1,
        kind: "capi_purchase",
        text: "purchase",
        idempotencyKey: "capi:1001",
        createdAt: FIXED_NOW,
      }),
    );

    const dupOutboxExit = await Effect.runPromiseExit(
      db.insert(outbox).values({
        id: o2,
        kind: "capi_purchase",
        text: "purchase dup",
        idempotencyKey: "capi:1001",
        createdAt: FIXED_NOW,
      }),
    );

    expect(dupOutboxExit._tag).toBe("Failure");

    const w1 = await Effect.runPromise(newId(RestockWaitlistId));
    const w2 = await Effect.runPromise(newId(RestockWaitlistId));
    const w3 = await Effect.runPromise(newId(RestockWaitlistId));

    await Effect.runPromise(
      db.insert(restockWaitlists).values({
        id: w1,
        productId,
        channel: "wesend_sms",
        contact: "99112233",
        createdAt: FIXED_NOW,
      }),
    );

    const dupWaitlistExit = await Effect.runPromiseExit(
      db.insert(restockWaitlists).values({
        id: w2,
        productId,
        channel: "wesend_sms",
        contact: "99112233",
        createdAt: FIXED_NOW,
      }),
    );

    expect(dupWaitlistExit._tag).toBe("Failure");

    // Notified rows no longer block a fresh waitlist signup for the same contact.
    const notifiedExit = await Effect.runPromiseExit(
      db.insert(restockWaitlists).values({
        id: w3,
        productId,
        channel: "wesend_sms",
        contact: "99112233",
        notifiedAt: FIXED_NOW,
        notifiedRestockKey: "restock-1",
        createdAt: FIXED_NOW,
      }),
    );

    expect(notifiedExit._tag).toBe("Success");
  });

  it("refuses non-loopback DATABASE_URL in testDatabase", async () => {
    const remoteConfig = ConfigProvider.fromUnknown({
      DATABASE_URL: "postgres://user:pass@db.planetscale.com:5432/prod",
    });

    const guarded = testDatabase.pipe(Layer.provide(ConfigProvider.layer(remoteConfig)));

    const exit = await Effect.runPromiseExit(Layer.build(guarded).pipe(Effect.scoped));

    expect(exit._tag).toBe("Failure");
  });
});
