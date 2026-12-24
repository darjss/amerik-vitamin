import type { OrderId, OrderSource, ProductId } from "@amerik/contracts";
import { Database, dieOnDatabaseError, notify, schema, transaction } from "@amerik/db";
import { and, asc, count, eq, gt, gte, inArray, isNull, lt, lte, ne, sum } from "drizzle-orm";
import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import * as Result from "effect/Result";

import {
  formatTugrik,
  roundToOneDecimal,
  roundToTwoDecimals,
  ubYesterdayWindow,
} from "./ub-time.ts";

const {
  adSpendDaily,
  brands,
  khanBankCredits,
  orderLines,
  orders,
  outbox,
  packingTicks,
  payments,
  products,
  stockMoves,
} = schema;

const VELOCITY_WINDOW_DAYS = 30;

const LOW_STOCK_RUNWAY_DAYS = 14;

const DIGEST_TOP_LOW_STOCK = 8;

export interface ChannelSplitSummary {
  readonly websiteOrders: number;
  readonly websiteRevenueTugrik: number;
  readonly messengerOrders: number;
  readonly messengerRevenueTugrik: number;
  readonly otherOrders: number;
  readonly otherRevenueTugrik: number;
}

export interface MarginSummary {
  readonly grossMarginPct: number | null;
  readonly costedRevenueTugrik: number;
  readonly costedCogsTugrik: number;
  readonly costedGrossProfitTugrik: number;
  readonly costedLines: number;
  readonly totalLines: number;
  readonly knownCostCoveragePct: number;
}

export interface PendingPacksSummary {
  readonly readyToPackCount: number;
  readonly packedCount: number;
  readonly totalPending: number;
}

export interface LowStockFastMover {
  readonly productId: ProductId;
  readonly brand: string;
  readonly name: string;
  readonly nameMn: string;
  readonly stock: number;
  readonly sold30: number;
  readonly dailyVelocity: number;
  readonly runwayDays: number;
}

export interface AdSpendSummary {
  readonly spendUsdCents: number;
  readonly spendTugrik: number;
  readonly impressions: number;
  readonly clicks: number;
  readonly roas: number | null;
}

export interface DailyDigest {
  readonly ubDate: string;
  readonly windowStartUtc: string;
  readonly windowEndUtc: string;
  readonly paidRevenueTugrik: number;
  readonly paidOrderCount: number;
  readonly averageOrderValueTugrik: number;
  readonly channels: ChannelSplitSummary;
  readonly margin: MarginSummary;
  readonly pendingPacks: PendingPacksSummary;
  readonly unmatchedKhanCount: number;
  readonly unmatchedKhanAmountTugrik: number;
  readonly lowStockFastMovers: ReadonlyArray<LowStockFastMover>;
  readonly adSpend: AdSpendSummary;
  readonly unsentSms: number;
  readonly unsentMetaPurchases: number;
}

export interface EnqueuedDailyDigest {
  readonly digest: DailyDigest;
  readonly text: string;
  readonly idempotencyKey: string;
}

type ChannelBucket = "website" | "messenger" | "other";

const classifyChannel = (source: OrderSource): ChannelBucket =>
  Match.value(source).pipe(
    Match.whenOr("web", "brand_site", (): ChannelBucket => "website"),
    Match.whenOr("messenger_bot", "messenger_human", (): ChannelBucket => "messenger"),
    Match.whenOr("phone", "walk_in", "notebook", (): ChannelBucket => "other"),
    Match.exhaustive,
  );

const formatUsdFromCents = (cents: number): string => `$${(cents / 100).toFixed(2)}`;

export const buildDailyDigest = Effect.fn("Ops.buildDailyDigest")(function* buildDailyDigest(
  referenceDate?: DateTime.Utc,
) {
  const db = yield* Database;
  const now = referenceDate ?? (yield* DateTime.now);
  const { ubDate, windowStartUtc, windowEndUtc } = ubYesterdayWindow(now);

  const velocitySinceUtc = DateTime.toDateUtc(
    DateTime.subtract(now, { days: VELOCITY_WINDOW_DAYS }),
  );

  const nowUtc = DateTime.toDateUtc(now);

  const [
    paidPaymentRows,
    pendingPackOrders,
    unmatchedKhanRows,
    activeProductRows,
    sold30Rows,
    metaSpendRows,
    unsentRows,
  ] = yield* Effect.all([
    db
      .select({
        orderId: payments.orderId,
        amount: payments.amount,
        source: orders.source,
      })
      .from(payments)
      .innerJoin(orders, eq(orders.id, payments.orderId))
      .where(
        and(
          gte(payments.createdAt, windowStartUtc),
          lt(payments.createdAt, windowEndUtc),
          gt(payments.amount, 0),
          ne(orders.status, "cancelled"),
        ),
      ),
    db
      .select({
        id: orders.id,
        status: orders.status,
      })
      .from(orders)
      .where(inArray(orders.status, ["paid", "ready_to_pack"])),
    db
      .select({
        amount: khanBankCredits.amount,
      })
      .from(khanBankCredits)
      .where(isNull(khanBankCredits.paymentId)),
    db
      .select({
        id: products.id,
        brand: brands.name,
        name: products.name,
        nameMn: products.nameMn,
        stock: products.stock,
      })
      .from(products)
      .innerJoin(brands, eq(brands.id, products.brandId))
      .where(and(eq(products.active, true), isNull(products.archivedAt)))
      .orderBy(asc(products.name)),
    db
      .select({
        productId: stockMoves.productId,
        change: sum(stockMoves.change).mapWith(Number),
      })
      .from(stockMoves)
      .where(
        and(
          eq(stockMoves.reason, "sale"),
          gte(stockMoves.createdAt, velocitySinceUtc),
          lte(stockMoves.createdAt, nowUtc),
        ),
      )
      .groupBy(stockMoves.productId),
    db
      .select({
        spendUsdCents: adSpendDaily.spendUsdCents,
        spendTugrik: adSpendDaily.spendTugrik,
        impressions: adSpendDaily.impressions,
        clicks: adSpendDaily.clicks,
      })
      .from(adSpendDaily)
      .where(and(eq(adSpendDaily.day, ubDate), eq(adSpendDaily.platform, "meta"))),
    db
      .select({ kind: outbox.kind, waiting: count() })
      .from(outbox)
      .where(
        and(
          isNull(outbox.sentAt),
          inArray(outbox.kind, [
            "capi_purchase",
            "wesend_sms",
            "restock_waitlist",
            "order_dispatched",
            "abandoned_pay_reminder",
          ]),
          gte(outbox.createdAt, windowStartUtc),
          lt(outbox.createdAt, windowEndUtc),
        ),
      )
      .groupBy(outbox.kind),
  ]).pipe(dieOnDatabaseError);

  const revenueByOrder = new Map<
    OrderId,
    { readonly source: OrderSource; readonly amount: number }
  >();

  for (const payment of paidPaymentRows) {
    const existing = revenueByOrder.get(payment.orderId);
    const nextAmount = (existing?.amount ?? 0) + payment.amount;
    revenueByOrder.set(payment.orderId, { source: payment.source, amount: nextAmount });
  }

  const paidOrderIds = Array.from(revenueByOrder.keys());
  const pendingPackOrderIds = pendingPackOrders.map((order) => order.id);

  const [paidOrderLineRows, pendingOrderLineRows, pendingTickRows] = yield* Effect.all([
    paidOrderIds.length === 0
      ? Effect.succeed([])
      : db
          .select({
            orderId: orderLines.orderId,
            quantity: orderLines.quantity,
            unitPrice: orderLines.unitPrice,
            unitCost: orderLines.unitCost,
            productCost: products.cost,
          })
          .from(orderLines)
          .innerJoin(products, eq(products.id, orderLines.productId))
          .where(inArray(orderLines.orderId, paidOrderIds)),
    pendingPackOrderIds.length === 0
      ? Effect.succeed([])
      : db
          .select({
            orderId: orderLines.orderId,
            productId: orderLines.productId,
          })
          .from(orderLines)
          .where(inArray(orderLines.orderId, pendingPackOrderIds)),
    pendingPackOrderIds.length === 0
      ? Effect.succeed([])
      : db
          .select({
            orderId: packingTicks.orderId,
            productId: packingTicks.productId,
            bagged: packingTicks.bagged,
          })
          .from(packingTicks)
          .where(inArray(packingTicks.orderId, pendingPackOrderIds)),
  ]).pipe(dieOnDatabaseError);

  let paidRevenueTugrik = 0;
  let websiteOrders = 0;
  let websiteRevenueTugrik = 0;
  let messengerOrders = 0;
  let messengerRevenueTugrik = 0;
  let otherOrders = 0;
  let otherRevenueTugrik = 0;

  for (const entry of revenueByOrder.values()) {
    paidRevenueTugrik += entry.amount;
    const bucket = classifyChannel(entry.source);
    websiteOrders += bucket === "website" ? 1 : 0;
    websiteRevenueTugrik += bucket === "website" ? entry.amount : 0;
    messengerOrders += bucket === "messenger" ? 1 : 0;
    messengerRevenueTugrik += bucket === "messenger" ? entry.amount : 0;
    otherOrders += bucket === "other" ? 1 : 0;
    otherRevenueTugrik += bucket === "other" ? entry.amount : 0;
  }

  const paidOrderCount = revenueByOrder.size;

  const averageOrderValueTugrik =
    paidOrderCount > 0 ? Math.round(paidRevenueTugrik / paidOrderCount) : 0;

  let costedRevenueTugrik = 0;
  let costedCogsTugrik = 0;
  let costedLines = 0;

  for (const line of paidOrderLineRows) {
    const knownUnitCost = line.unitCost ?? line.productCost;
    const isCosted = knownUnitCost !== null;
    costedLines += isCosted ? 1 : 0;
    costedRevenueTugrik += isCosted ? line.quantity * line.unitPrice : 0;
    costedCogsTugrik += isCosted ? line.quantity * knownUnitCost : 0;
  }

  const totalLines = paidOrderLineRows.length;

  const knownCostCoveragePct =
    totalLines > 0 ? roundToOneDecimal((costedLines / totalLines) * 100) : 0;

  const costedGrossProfitTugrik = costedRevenueTugrik - costedCogsTugrik;

  const grossMarginPct =
    costedLines > 0 && costedRevenueTugrik > 0
      ? roundToOneDecimal((costedGrossProfitTugrik / costedRevenueTugrik) * 100)
      : null;

  const linesByPendingOrder = Map.groupBy(pendingOrderLineRows, (line) => line.orderId);

  const baggedTickKeys = new Set(
    Arr.filterMap(pendingTickRows, (tick) =>
      tick.bagged ? Result.succeed(`${tick.orderId}:${tick.productId}`) : Result.failVoid,
    ),
  );

  let packedCount = 0;
  let readyToPackCount = 0;

  for (const order of pendingPackOrders) {
    const lines = linesByPendingOrder.get(order.id) ?? [];

    const allBagged =
      lines.length > 0 &&
      lines.every((line) => baggedTickKeys.has(`${order.id}:${line.productId}`));

    packedCount += allBagged ? 1 : 0;
    readyToPackCount += allBagged ? 0 : 1;
  }

  const unmatchedKhanCount = unmatchedKhanRows.length;
  const unmatchedKhanAmountTugrik = unmatchedKhanRows.reduce((acc, row) => acc + row.amount, 0);

  const sold30ByProduct = new Map<ProductId, number>(
    sold30Rows.map((row) => [row.productId, Math.max(0, -(row.change ?? 0))]),
  );

  const lowStockFastMovers = Arr.filterMap(activeProductRows, (product) => {
    const sold30 = sold30ByProduct.get(product.id) ?? 0;
    const stock = product.stock;
    const dailyVelocity = sold30 / VELOCITY_WINDOW_DAYS;

    const rawRunwayDays =
      stock === null || dailyVelocity <= 0 ? Number.POSITIVE_INFINITY : stock / dailyVelocity;

    const shouldFlag =
      sold30 > 0 && stock !== null && (stock <= 0 || rawRunwayDays < LOW_STOCK_RUNWAY_DAYS);

    return shouldFlag
      ? Result.succeed<LowStockFastMover>({
          productId: product.id,
          brand: product.brand,
          name: product.name,
          nameMn: product.nameMn,
          stock,
          sold30,
          dailyVelocity: roundToTwoDecimals(dailyVelocity),
          runwayDays: stock <= 0 ? 0 : roundToOneDecimal(rawRunwayDays),
        })
      : Result.failVoid;
  }).toSorted(
    (a, b) =>
      a.runwayDays - b.runwayDays || b.sold30 - a.sold30 || a.name.localeCompare(b.name, "en"),
  );

  const spendUsdCents = metaSpendRows.reduce((acc, row) => acc + row.spendUsdCents, 0);
  const spendTugrik = metaSpendRows.reduce((acc, row) => acc + row.spendTugrik, 0);
  const impressions = metaSpendRows.reduce((acc, row) => acc + row.impressions, 0);
  const clicks = metaSpendRows.reduce((acc, row) => acc + row.clicks, 0);
  const roas = spendTugrik > 0 ? roundToTwoDecimals(paidRevenueTugrik / spendTugrik) : null;

  const unsentMetaPurchases = unsentRows.find((row) => row.kind === "capi_purchase")?.waiting ?? 0;

  const unsentSms = unsentRows.reduce((total, row) => total + row.waiting, 0) - unsentMetaPurchases;

  return {
    ubDate,
    windowStartUtc: windowStartUtc.toISOString(),
    windowEndUtc: windowEndUtc.toISOString(),
    paidRevenueTugrik,
    paidOrderCount,
    averageOrderValueTugrik,
    channels: {
      websiteOrders,
      websiteRevenueTugrik,
      messengerOrders,
      messengerRevenueTugrik,
      otherOrders,
      otherRevenueTugrik,
    },
    margin: {
      grossMarginPct,
      costedRevenueTugrik,
      costedCogsTugrik,
      costedGrossProfitTugrik,
      costedLines,
      totalLines,
      knownCostCoveragePct,
    },
    pendingPacks: {
      readyToPackCount,
      packedCount,
      totalPending: readyToPackCount + packedCount,
    },
    unmatchedKhanCount,
    unmatchedKhanAmountTugrik,
    lowStockFastMovers,
    adSpend: {
      spendUsdCents,
      spendTugrik,
      impressions,
      clicks,
      roas,
    },
    unsentSms,
    unsentMetaPurchases,
  } satisfies DailyDigest;
});

export const formatDailyDigestText = (digest: DailyDigest): string => {
  const channelExtra =
    digest.channels.otherOrders > 0
      ? ` · Бусад ${digest.channels.otherOrders} (${formatTugrik(digest.channels.otherRevenueTugrik)})`
      : "";

  const marginLine =
    digest.margin.grossMarginPct !== null
      ? `Бодит ашиг: ${digest.margin.grossMarginPct.toFixed(1)}% (өртөгтэй мөр ${digest.margin.costedLines}/${digest.margin.totalLines} · ${digest.margin.knownCostCoveragePct.toFixed(0)}%)`
      : `Бодит ашиг: тооцох өртөггүй (өртөгтэй мөр ${digest.margin.costedLines}/${digest.margin.totalLines})`;

  const khanLine =
    digest.unmatchedKhanCount > 0
      ? `Холбогдоогүй Хаан 7435 SMS: ${digest.unmatchedKhanCount} (${formatTugrik(digest.unmatchedKhanAmountTugrik)})`
      : "Холбогдоогүй Хаан 7435 SMS: 0";

  const roasSegment =
    digest.adSpend.roas !== null ? ` · ROAS ${digest.adSpend.roas.toFixed(2)}x` : "";

  const adSpendLine = `Meta зар сурталчилгаа: ${formatTugrik(digest.adSpend.spendTugrik)} (${formatUsdFromCents(digest.adSpend.spendUsdCents)})${roasSegment}`;

  const topLowStock = digest.lowStockFastMovers.slice(0, DIGEST_TOP_LOW_STOCK);

  const lowStockLines =
    topLowStock.length === 0
      ? ["Дуусаж буй хурдан бараа: байхгүй"]
      : [
          `Дуусаж буй хурдан бараа (${digest.lowStockFastMovers.length}):`,
          ...topLowStock.map(
            (item) =>
              `- ${item.name} · үлдэгдэл ${item.stock} · ${item.runwayDays.toFixed(1)} хоног (30х: ${item.sold30}ш)`,
          ),
        ];

  const unsentLines =
    digest.unsentSms + digest.unsentMetaPurchases > 0
      ? [`Илгээгдээгүй: SMS ${digest.unsentSms} · Meta ${digest.unsentMetaPurchases}`]
      : [];

  return [
    `Өглөөний тайлан · ${digest.ubDate} (УБ)`,
    `Орлого: ${formatTugrik(digest.paidRevenueTugrik)} · ${digest.paidOrderCount} захиалга (Дундаж: ${formatTugrik(digest.averageOrderValueTugrik)})`,
    `Суваг: Сайт ${digest.channels.websiteOrders} (${formatTugrik(digest.channels.websiteRevenueTugrik)}) · Messenger ${digest.channels.messengerOrders} (${formatTugrik(digest.channels.messengerRevenueTugrik)})${channelExtra}`,
    marginLine,
    `Савлах дараалал: ${digest.pendingPacks.totalPending} (Бэлдэх ${digest.pendingPacks.readyToPackCount} · Уутласан ${digest.pendingPacks.packedCount})`,
    khanLine,
    adSpendLine,
    ...unsentLines,
    ...lowStockLines,
  ].join("\n");
};

export const enqueueDailyDigest = Effect.fn("Ops.enqueueDailyDigest")(function* enqueueDailyDigest(
  referenceDate?: DateTime.Utc,
) {
  const digest = yield* buildDailyDigest(referenceDate);
  const text = formatDailyDigestText(digest);
  const idempotencyKey = `daily-digest:${digest.ubDate}`;

  yield* notify("daily_digest", text, {
    idempotencyKey,
    payload: { type: "daily_digest", ...digest },
  }).pipe(transaction);

  return { digest, text, idempotencyKey } satisfies EnqueuedDailyDigest;
});
