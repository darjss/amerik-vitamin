import {
  AdSpendDailyId,
  BrandId,
  CategoryId,
  KhanBankCreditId,
  OrderId,
  OutboxId,
  PaymentId,
  ProductId,
  StockMoveId,
} from "@amerik/contracts";
import { Database, schema } from "@amerik/db";
import { testDatabase } from "@amerik/db/testing";
import { eq } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";
import { describe, expect, it } from "vite-plus/test";

import { buildDailyDigest, enqueueDailyDigest, formatDailyDigestText } from "./daily-digest.ts";

const {
  adSpendDaily,
  brands,
  categories,
  khanBankCredits,
  orderLines,
  orders,
  outbox,
  packingTicks,
  payments,
  products,
  stockMoves,
} = schema;

const DIGEST_RUN_MS = DateTime.toEpochMillis(DateTime.makeUnsafe("2026-12-10T00:00:00Z"));

const BRAND_ID = BrandId.make("01940000-1100-7123-8000-000000000001");

const CATEGORY_ID = CategoryId.make("01940000-1101-7123-8000-000000000001");

const PROD_OUT = ProductId.make("01940000-1102-7123-8000-000000000001");

const PROD_LOW = ProductId.make("01940000-1102-7123-8000-000000000002");

const PROD_COVERED = ProductId.make("01940000-1102-7123-8000-000000000003");

const PROD_WATCH = ProductId.make("01940000-1102-7123-8000-000000000004");

const ORDER_A = OrderId.make("01940000-1103-7123-8000-000000000001");

const ORDER_B = OrderId.make("01940000-1103-7123-8000-000000000002");

const ORDER_BEFORE = OrderId.make("01940000-1103-7123-8000-000000000003");

const ORDER_AFTER = OrderId.make("01940000-1103-7123-8000-000000000004");

const ORDER_PACK_READY = OrderId.make("01940000-1103-7123-8000-000000000005");

const ORDER_PACK_BAGGED = OrderId.make("01940000-1103-7123-8000-000000000006");

const ORDER_PACK_COD = OrderId.make("01940000-1103-7123-8000-000000000007");

const ORDER_CANCELLED = OrderId.make("01940000-1103-7123-8000-000000000009");

const PAY_A = PaymentId.make("01940000-1104-7123-8000-000000000001");

const PAY_B = PaymentId.make("01940000-1104-7123-8000-000000000002");

const PAY_BEFORE = PaymentId.make("01940000-1104-7123-8000-000000000003");

const PAY_AFTER = PaymentId.make("01940000-1104-7123-8000-000000000004");

const REFUND = PaymentId.make("01940000-1104-7123-8000-000000000005");

const PAY_CANCELLED = PaymentId.make("01940000-1104-7123-8000-000000000006");

const utcDate = (iso: string): Date => DateTime.toDateUtc(DateTime.makeUnsafe(iso));

const seedCatalogAndSales = Effect.fn("OpsJobsTest.seedCatalogAndSales")(
  function* seedCatalogAndSales() {
    const db = yield* Database;
    const createdAt = utcDate("2026-11-01T00:00:00Z");

    yield* db
      .insert(brands)
      .values({ id: BRAND_ID, name: "NatureBell", slug: "naturebell", createdAt });

    yield* db
      .insert(categories)
      .values({ id: CATEGORY_ID, name: "Vitamins", slug: "vitamins", position: 1, createdAt });

    const base = { brandId: BRAND_ID, categoryId: CATEGORY_ID, active: true, createdAt };

    const makeProduct = (
      id: ProductId,
      slug: string,
      name: string,
      stock: number,
      price: number,
      cost: number | null,
    ) => ({
      ...base,
      id,
      slug,
      name,
      nameMn: name,
      line: name,
      count: 120,
      form: "capsule" as const,
      price,
      stock,
      cost,
    });

    yield* db
      .insert(products)
      .values([
        makeProduct(PROD_OUT, "d3-k2-240", "NatureBell D3+K2 240", 0, 75_000, null),
        makeProduct(PROD_LOW, "mag-120", "NatureBell Magnesium 120", 5, 65_000, 32_000),
        makeProduct(PROD_COVERED, "omega-180", "NatureBell Omega-3 180", 5, 80_000, 42_000),
        makeProduct(PROD_WATCH, "zinc-60", "NatureBell Zinc 60", 16, 50_000, 28_000),
      ]);

    const saleMove = (suffix: string, productId: ProductId, iso: string) => ({
      id: StockMoveId.make(`01940000-1108-7123-8000-00000000000${suffix}`),
      productId,
      change: -30,
      reason: "sale" as const,
      actor: "seed",
      createdAt: utcDate(iso),
    });

    yield* db
      .insert(stockMoves)
      .values([
        saleMove("1", PROD_OUT, "2026-12-05T04:00:00Z"),
        saleMove("2", PROD_LOW, "2026-12-06T04:00:00Z"),
        saleMove("3", PROD_COVERED, "2026-12-07T04:00:00Z"),
        saleMove("4", PROD_WATCH, "2026-12-08T04:00:00Z"),
      ]);
  },
);

const withTestDbAndClock = <A, E>(effect: Effect.Effect<A, E, Database>) =>
  Effect.runPromise(
    Effect.gen(function* runClocked() {
      yield* TestClock.setTime(DIGEST_RUN_MS);

      return yield* effect;
    }).pipe(Effect.provide(Layer.mergeAll(testDatabase, TestClock.layer()))),
  );

describe("PR-11 packages/ops scheduled operations (Postgres 17 + TestClock)", () => {
  it("computes UB UTC+8 daily digest boundaries, non-null-only margin, and idempotent outbox enqueue", async () => {
    const result = await withTestDbAndClock(
      Effect.gen(function* testDailyDigest() {
        const db = yield* Database;
        yield* seedCatalogAndSales();

        const orderRow = (
          id: OrderId,
          status: "new" | "delivered" | "shipped" | "ready_to_pack" | "cancelled",
          terms: "prepay" | "cod",
          source: "web" | "messenger_bot",
          total: number,
          iso: string,
        ) => ({
          id,
          status,
          terms,
          source,
          fulfillment: "courier" as const,
          deliveryFee: 7_000,
          total,
          createdAt: utcDate(iso),
        });

        yield* db
          .insert(orders)
          .values([
            orderRow(ORDER_A, "delivered", "prepay", "web", 212_000, "2026-12-08T16:20:00Z"),
            orderRow(ORDER_B, "delivered", "cod", "messenger_bot", 57_000, "2026-12-09T15:00:00Z"),
            orderRow(ORDER_BEFORE, "delivered", "prepay", "web", 72_000, "2026-12-08T15:00:00Z"),
            orderRow(ORDER_AFTER, "shipped", "prepay", "web", 87_000, "2026-12-09T16:20:00Z"),
            orderRow(
              ORDER_PACK_READY,
              "ready_to_pack",
              "prepay",
              "web",
              72_000,
              "2026-12-09T10:00:00Z",
            ),
            orderRow(
              ORDER_PACK_BAGGED,
              "ready_to_pack",
              "prepay",
              "web",
              57_000,
              "2026-12-09T11:00:00Z",
            ),
            orderRow(ORDER_CANCELLED, "cancelled", "prepay", "web", 57_000, "2026-12-09T09:00:00Z"),
            orderRow(ORDER_PACK_COD, "new", "cod", "messenger_bot", 55_000, "2026-12-09T12:00:00Z"),
          ]);

        yield* db.insert(orderLines).values([
          {
            orderId: ORDER_A,
            productId: PROD_LOW,
            quantity: 2,
            unitPrice: 65_000,
            unitCost: 40_000,
          },
          { orderId: ORDER_A, productId: PROD_OUT, quantity: 1, unitPrice: 75_000, unitCost: null },
          {
            orderId: ORDER_B,
            productId: PROD_WATCH,
            quantity: 1,
            unitPrice: 50_000,
            unitCost: 30_000,
          },
          {
            orderId: ORDER_CANCELLED,
            productId: PROD_WATCH,
            quantity: 1,
            unitPrice: 50_000,
            unitCost: 10_000,
          },
          {
            orderId: ORDER_PACK_READY,
            productId: PROD_LOW,
            quantity: 1,
            unitPrice: 65_000,
            unitCost: 32_000,
          },
          {
            orderId: ORDER_PACK_BAGGED,
            productId: PROD_WATCH,
            quantity: 1,
            unitPrice: 50_000,
            unitCost: 28_000,
          },
        ]);

        yield* db.insert(packingTicks).values({
          orderId: ORDER_PACK_BAGGED,
          productId: PROD_WATCH,
          pickedQty: 1,
          bagged: true,
          actor: "mom",
          updatedAt: utcDate("2026-12-09T12:00:00Z"),
        });

        const payRow = (
          id: PaymentId,
          orderId: OrderId,
          amount: number,
          method: "qpay" | "cash" | "transfer",
          iso: string,
        ) => ({ id, orderId, amount, method, actor: method, createdAt: utcDate(iso) });

        yield* db
          .insert(payments)
          .values([
            payRow(PAY_A, ORDER_A, 212_000, "qpay", "2026-12-08T16:30:00Z"),
            payRow(PAY_B, ORDER_B, 57_000, "cash", "2026-12-09T15:30:00Z"),
            payRow(PAY_BEFORE, ORDER_BEFORE, 72_000, "qpay", "2026-12-08T15:30:00Z"),
            payRow(PAY_AFTER, ORDER_AFTER, 87_000, "qpay", "2026-12-09T16:30:00Z"),
            payRow(PAY_CANCELLED, ORDER_CANCELLED, 57_000, "transfer", "2026-12-09T10:00:00Z"),
            payRow(REFUND, ORDER_BEFORE, -12_000, "transfer", "2026-12-09T05:00:00Z"),
          ]);

        yield* db.insert(khanBankCredits).values([
          {
            id: KhanBankCreditId.make("01940000-1105-7123-8000-000000000001"),
            sha256: "sha256-unmatched-1",
            account: "7435",
            amount: 72_000,
            description: "unknown note",
            rawSms: "7435 +72000",
            happenedAt: utcDate("2026-12-09T09:00:00Z"),
            paymentId: null,
            receivedAt: utcDate("2026-12-09T09:01:00Z"),
          },
          {
            id: KhanBankCreditId.make("01940000-1105-7123-8000-000000000002"),
            sha256: "sha256-matched-1",
            account: "7435",
            amount: 212_000,
            description: "10001",
            rawSms: "7435 +212000",
            happenedAt: utcDate("2026-12-08T16:25:00Z"),
            paymentId: PAY_A,
            matchedOrderId: ORDER_A,
            receivedAt: utcDate("2026-12-08T16:26:00Z"),
          },
        ]);

        yield* db.insert(adSpendDaily).values({
          id: AdSpendDailyId.make("01940000-1107-7123-8000-000000000001"),
          day: "2026-12-09",
          platform: "meta",
          campaignId: "camp-1",
          campaignName: "Winter D3 Reels",
          spendUsdCents: 2_500,
          spendTugrik: 85_000,
          impressions: 12_000,
          clicks: 340,
          syncedAt: utcDate("2026-12-09T23:00:00Z"),
        });

        yield* db.insert(outbox).values({
          id: OutboxId.make("01940000-1108-7123-8000-000000000001"),
          kind: "order_dispatched",
          text: "never sent",
          createdAt: utcDate("2026-12-09T09:00:00Z"),
        });

        const digest = yield* buildDailyDigest();
        const text = formatDailyDigestText(digest);
        const firstEnqueue = yield* enqueueDailyDigest();
        const secondEnqueue = yield* enqueueDailyDigest();

        const outboxRows = yield* db.select().from(outbox).where(eq(outbox.kind, "daily_digest"));

        return { digest, text, firstEnqueue, secondEnqueue, outboxRows };
      }),
    );

    expect(result.digest.ubDate).toBe("2026-12-09");
    expect(result.digest.windowStartUtc).toBe("2026-12-08T16:00:00.000Z");
    expect(result.digest.windowEndUtc).toBe("2026-12-09T16:00:00.000Z");
    expect(result.digest.paidRevenueTugrik).toBe(314_000);
    expect(result.digest.paidOrderCount).toBe(3);
    expect(result.digest.averageOrderValueTugrik).toBe(108_667);
    expect(result.digest.channels).toEqual({
      websiteOrders: 2,
      websiteRevenueTugrik: 257_000,
      messengerOrders: 1,
      messengerRevenueTugrik: 57_000,
      otherOrders: 0,
      otherRevenueTugrik: 0,
    });
    expect(result.digest.margin).toEqual({
      grossMarginPct: 38.9,
      costedRevenueTugrik: 180_000,
      costedCogsTugrik: 110_000,
      costedGrossProfitTugrik: 70_000,
      costedLines: 2,
      totalLines: 3,
      knownCostCoveragePct: 66.7,
    });
    expect(result.digest.pendingPacks).toEqual({
      readyToPackCount: 2,
      packedCount: 1,
      totalPending: 3,
    });
    expect(result.digest.unmatchedKhanCount).toBe(1);
    expect(result.digest.unmatchedKhanAmountTugrik).toBe(72_000);
    expect(result.digest.lowStockFastMovers.map((item) => item.productId)).toEqual([
      PROD_OUT,
      PROD_LOW,
      PROD_COVERED,
    ]);
    expect(result.digest.adSpend).toEqual({
      spendUsdCents: 2_500,
      spendTugrik: 85_000,
      impressions: 12_000,
      clicks: 340,
      roas: 3.69,
    });
    expect(result.text).toContain("Өглөөний тайлан · 2026-12-09 (УБ)");
    expect(result.text).toContain("314,000₮");
    expect(result.text).toContain("ROAS 3.69x");
    expect(result.text).toContain("Илгээгдээгүй: SMS 1 · Meta 0");
    expect(result.firstEnqueue.idempotencyKey).toBe("daily-digest:2026-12-09");
    expect(result.secondEnqueue.idempotencyKey).toBe("daily-digest:2026-12-09");
    expect(result.outboxRows).toHaveLength(1);
  });
});
