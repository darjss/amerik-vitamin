import {
  AdSpendDailyId,
  AmazonOrderNumber,
  BrandId,
  CategoryId,
  KhanBankCreditId,
  OrderId,
  OutboxId,
  PaymentId,
  ProductId,
  StockMoveId,
  SupplierOrderId,
} from "@amerik/contracts";
import { Database, schema } from "@amerik/db";
import { testDatabase } from "@amerik/db/testing";
import { eq } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";
import { describe, expect, it } from "vite-plus/test";

import {
  MetaAdsClient,
  MetaAdsSyncError,
  MetaCampaignId,
  syncMetaAdSpend,
} from "./ad-spend-sync.ts";
import { buildWeeklyBuyPlan, enqueueWeeklyBuyPlan, formatWeeklyBuyPlanText } from "./buy-plan.ts";
import { buildDailyDigest, enqueueDailyDigest, formatDailyDigestText } from "./daily-digest.ts";
import {
  formatZernioSummaryText,
  summarizeZernioPerformance,
  ZernioAnalyticsClient,
  ZernioAnalyticsError,
  ZernioPostId,
} from "./zernio-analytics.ts";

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
  supplierOrderLines,
  supplierOrders,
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

const PAY_A = PaymentId.make("01940000-1104-7123-8000-000000000001");

const PAY_B = PaymentId.make("01940000-1104-7123-8000-000000000002");

const PAY_BEFORE = PaymentId.make("01940000-1104-7123-8000-000000000003");

const PAY_AFTER = PaymentId.make("01940000-1104-7123-8000-000000000004");

const SUPPLIER_OPEN = SupplierOrderId.make("01940000-1106-7123-8000-000000000001");

const SUPPLIER_CLOSED = SupplierOrderId.make("01940000-1106-7123-8000-000000000002");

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
          status: "delivered" | "shipped" | "ready_to_pack",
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
          method: "qpay" | "cash",
          iso: string,
        ) => ({ id, orderId, amount, method, actor: method, createdAt: utcDate(iso) });

        yield* db
          .insert(payments)
          .values([
            payRow(PAY_A, ORDER_A, 212_000, "qpay", "2026-12-08T16:30:00Z"),
            payRow(PAY_B, ORDER_B, 57_000, "cash", "2026-12-09T15:30:00Z"),
            payRow(PAY_BEFORE, ORDER_BEFORE, 72_000, "qpay", "2026-12-08T15:30:00Z"),
            payRow(PAY_AFTER, ORDER_AFTER, 87_000, "qpay", "2026-12-09T16:30:00Z"),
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
    expect(result.digest.paidRevenueTugrik).toBe(269_000);
    expect(result.digest.paidOrderCount).toBe(2);
    expect(result.digest.averageOrderValueTugrik).toBe(134_500);
    expect(result.digest.channels).toEqual({
      websiteOrders: 1,
      websiteRevenueTugrik: 212_000,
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
      readyToPackCount: 1,
      packedCount: 1,
      totalPending: 2,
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
      roas: 3.16,
    });
    expect(result.text).toContain("Өглөөний тайлан · 2026-12-09 (УБ)");
    expect(result.text).toContain("269,000₮");
    expect(result.text).toContain("ROAS 3.16x");
    expect(result.text).toContain("Илгээгдээгүй: SMS 1 · Meta 0");
    expect(result.firstEnqueue.idempotencyKey).toBe("daily-digest:2026-12-09");
    expect(result.secondEnqueue.idempotencyKey).toBe("daily-digest:2026-12-09");
    expect(result.outboxRows).toHaveLength(1);
  });

  it("builds weekly buy plan accounting for open inbound lines, priority order, and null costs", async () => {
    const result = await withTestDbAndClock(
      Effect.gen(function* testBuyPlan() {
        const db = yield* Database;
        yield* seedCatalogAndSales();

        yield* db.insert(supplierOrders).values([
          {
            id: SUPPLIER_OPEN,
            number: AmazonOrderNumber.make("111-1111111-1111111"),
            supplier: "amazon",
            orderedOn: "2026-12-01",
          },
          {
            id: SUPPLIER_CLOSED,
            number: AmazonOrderNumber.make("222-2222222-2222222"),
            supplier: "amazon",
            orderedOn: "2026-11-15",
          },
        ]);

        yield* db.insert(supplierOrderLines).values([
          {
            orderId: SUPPLIER_OPEN,
            asin: "B000000001",
            title: "Mag",
            qty: 10,
            received: 5,
            productId: PROD_LOW,
          },
          {
            orderId: SUPPLIER_OPEN,
            asin: "B000000002",
            title: "Omega",
            qty: 40,
            received: 0,
            productId: PROD_COVERED,
          },
          {
            orderId: SUPPLIER_CLOSED,
            asin: "B000000003",
            title: "Zinc",
            qty: 30,
            received: 0,
            productId: PROD_WATCH,
            closedAt: utcDate("2026-12-01T00:00:00Z"),
          },
        ]);

        const plan = yield* buildWeeklyBuyPlan();
        const text = formatWeeklyBuyPlanText(plan);
        const firstEnqueue = yield* enqueueWeeklyBuyPlan();
        const secondEnqueue = yield* enqueueWeeklyBuyPlan();

        const outboxRows = yield* db
          .select()
          .from(outbox)
          .where(eq(outbox.idempotencyKey, firstEnqueue.idempotencyKey));

        return { plan, text, firstEnqueue, secondEnqueue, outboxRows };
      }),
    );

    expect(result.plan.isoWeek).toBe("2026-W50");
    expect(result.plan.items.map((item) => item.productId)).toEqual([
      PROD_OUT,
      PROD_LOW,
      PROD_WATCH,
    ]);
    expect(result.plan.items.map((item) => item.priority)).toEqual(["urgent", "soon", "watch"]);
    expect(result.plan.items[0]?.recommendedReorderQty).toBe(45);
    expect(result.plan.items[0]?.unitCostTugrik).toBeNull();
    expect(result.plan.items[0]?.estimatedLandedCostTugrik).toBeNull();
    expect(result.plan.items[1]?.inboundQty).toBe(5);
    expect(result.plan.items[1]?.recommendedReorderQty).toBe(35);
    expect(result.plan.items[1]?.estimatedLandedCostTugrik).toBe(1_120_000);
    expect(result.plan.items[2]?.recommendedReorderQty).toBe(29);
    expect(result.plan.unknownCostItemCount).toBe(1);
    expect(result.plan.totalKnownLandedCostTugrik).toBe(1_932_000);
    expect(result.text).toContain("2026-W50");
    expect(result.text).toContain("өртөг тодорхойгүй");
    expect(result.firstEnqueue.idempotencyKey).toBe("buy-plan:2026-W50");
    expect(result.secondEnqueue.idempotencyKey).toBe("buy-plan:2026-W50");
    expect(result.outboxRows).toHaveLength(1);
  });

  it("upserts Meta ad spend rows idempotently and surfaces typed MetaAdsSyncError", async () => {
    const campaignA = MetaCampaignId.make("camp-d3");
    const campaignB = MetaCampaignId.make("camp-mag");

    const makeStub = (spendA: number, nameA: string) => ({
      fetchDailyInsights: () =>
        Effect.succeed([
          {
            day: "2026-12-08",
            campaignId: campaignA,
            campaignName: nameA,
            spendUsd: spendA,
            impressions: 5_000,
            clicks: 120,
          },
          {
            day: "2026-12-09",
            campaignId: campaignB,
            campaignName: "Mag Collage",
            spendUsd: 20,
            impressions: 8_400,
            clicks: 245,
          },
        ]),
    });

    const failingStub = {
      fetchDailyInsights: () =>
        Effect.fail(
          new MetaAdsSyncError({ reason: "upstream_failed", message: "429", status: 429 }),
        ),
    };

    const result = await withTestDbAndClock(
      Effect.gen(function* testMetaSync() {
        const db = yield* Database;
        const range = { since: "2026-12-08", until: "2026-12-09" };

        const firstRun = yield* syncMetaAdSpend(range, 3_450).pipe(
          Effect.provideService(MetaAdsClient, makeStub(12.5, "D3 Reels")),
        );

        const secondRun = yield* syncMetaAdSpend(range, 3_450).pipe(
          Effect.provideService(MetaAdsClient, makeStub(15.0, "D3 Reels v2")),
        );

        const rows = yield* db.select().from(adSpendDaily);

        const upstreamFailure = yield* Effect.exit(
          syncMetaAdSpend(range, 3_450).pipe(Effect.provideService(MetaAdsClient, failingStub)),
        );

        const badRangeFailure = yield* Effect.exit(
          syncMetaAdSpend({ since: "2026-12-10", until: "2026-12-09" }, 3_450).pipe(
            Effect.provideService(MetaAdsClient, makeStub(12.5, "D3 Reels")),
          ),
        );

        return { firstRun, secondRun, rows, upstreamFailure, badRangeFailure };
      }),
    );

    expect(result.firstRun.syncedRows).toBe(2);
    expect(result.firstRun.totalSpendTugrik).toBe(112_125);
    expect(result.secondRun.totalSpendTugrik).toBe(120_750);
    expect(result.rows).toHaveLength(2);
    expect(result.rows.find((row) => row.campaignId === "camp-d3")?.spendTugrik).toBe(51_750);
    expect(Exit.isFailure(result.upstreamFailure)).toBe(true);
    expect(Exit.isFailure(result.badRangeFailure)).toBe(true);
  });

  it("aggregates and ranks Zernio read-only post performance deterministically", async () => {
    const stubClient = {
      fetchPostMetrics: () =>
        Effect.succeed([
          {
            postId: ZernioPostId.make("post-3"),
            platform: "instagram" as const,
            format: "reel" as const,
            title: "Arrival Unboxing",
            contentTag: "arrival_reel",
            publishedAt: "2026-12-05T03:00:00Z",
            impressions: 9_000,
            reach: 7_500,
            clicks: 90,
            dmStarts: 4,
            conversions: 0,
            revenueTugrik: 0,
          },
          {
            postId: ZernioPostId.make("post-1"),
            platform: "facebook" as const,
            format: "post" as const,
            title: "Mom Collage D3+K2",
            contentTag: "catalog_collage",
            publishedAt: "2026-12-06T03:00:00Z",
            impressions: 4_000,
            reach: 3_500,
            clicks: 160,
            dmStarts: 35,
            conversions: 12,
            revenueTugrik: 900_000,
          },
          {
            postId: ZernioPostId.make("post-2"),
            platform: "instagram" as const,
            format: "reel" as const,
            title: "Magnesium Dosage FAQ",
            contentTag: "faq_reel",
            publishedAt: "2026-12-07T03:00:00Z",
            impressions: 6_000,
            reach: 5_200,
            clicks: 210,
            dmStarts: 20,
            conversions: 5,
            revenueTugrik: 325_000,
          },
          {
            postId: ZernioPostId.make("post-4"),
            platform: "facebook" as const,
            format: "carousel" as const,
            title: "Winter Routine Slide",
            contentTag: "faq_reel",
            publishedAt: "2026-12-08T03:00:00Z",
            impressions: 3_000,
            reach: 2_600,
            clicks: 45,
          },
        ]),
    };

    const failingClient = {
      fetchPostMetrics: () =>
        Effect.fail(
          new ZernioAnalyticsError({ reason: "upstream_failed", message: "503", status: 503 }),
        ),
    };

    const { summary, text, invalidWindowExit, upstreamExit } = await Effect.runPromise(
      Effect.gen(function* runZernioTests() {
        yield* TestClock.setTime(DIGEST_RUN_MS);

        const summaryValue = yield* summarizeZernioPerformance(7).pipe(
          Effect.provideService(ZernioAnalyticsClient, stubClient),
        );

        const formattedText = formatZernioSummaryText(summaryValue);

        const invalidExit = yield* Effect.exit(
          summarizeZernioPerformance(0).pipe(
            Effect.provideService(ZernioAnalyticsClient, stubClient),
          ),
        );

        const failExit = yield* Effect.exit(
          summarizeZernioPerformance(7).pipe(
            Effect.provideService(ZernioAnalyticsClient, failingClient),
          ),
        );

        return {
          summary: summaryValue,
          text: formattedText,
          invalidWindowExit: invalidExit,
          upstreamExit: failExit,
        };
      }).pipe(Effect.provide(TestClock.layer())),
    );

    expect(summary.windowDays).toBe(7);
    expect(summary.sinceUbDate).toBe("2026-12-03");
    expect(summary.untilUbDate).toBe("2026-12-09");
    expect(summary.totals).toEqual({
      postCount: 4,
      impressions: 22_000,
      reach: 18_800,
      clicks: 505,
      dmStarts: 59,
      conversions: 17,
      revenueTugrik: 1_225_000,
      clickThroughRatePct: 2.3,
      dmToConversionPct: 28.81,
    });
    expect(summary.topPerformers.map((post) => post.postId)).toEqual([
      "post-1",
      "post-2",
      "post-3",
      "post-4",
    ]);
    expect(summary.byContentTag.map((tag) => tag.contentTag)).toEqual([
      "catalog_collage",
      "faq_reel",
      "arrival_reel",
    ]);
    expect(summary.zeroConversionPosts.map((post) => post.postId)).toEqual(["post-3", "post-4"]);
    expect(text).toContain("2026-12-03–2026-12-09");
    expect(text).toContain("Захиалга авчраагүй пост: 2");
    expect(Exit.isFailure(invalidWindowExit)).toBe(true);
    expect(Exit.isFailure(upstreamExit)).toBe(true);
  });
});
