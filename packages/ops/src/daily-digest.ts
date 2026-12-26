import type { OrderSource, ProductId } from "@amerik/contracts";
import { Database, dieOnDatabaseError, notify, schema, toShip, transaction } from "@amerik/db";
import { and, asc, count, eq, gte, inArray, isNull, lt, lte, sum } from "drizzle-orm";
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

type ChannelBucket = "website" | "messenger" | "other";

const classifyChannel = (source: OrderSource): ChannelBucket =>
  Match.value(source).pipe(
    Match.whenOr("web", "brand_site", (): ChannelBucket => "website"),
    Match.whenOr("messenger_bot", "messenger_human", (): ChannelBucket => "messenger"),
    Match.whenOr("phone", "walk_in", "notebook", (): ChannelBucket => "other"),
    Match.exhaustive,
  );

const formatUsdFromCents = (cents: number): string => `$${(cents / 100).toFixed(2)}`;

const sumBy = <Row>(rows: ReadonlyArray<Row>, amount: (row: Row) => number) =>
  rows.reduce((total, row) => total + amount(row), 0);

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
        status: orders.status,
      })
      .from(payments)
      .innerJoin(orders, eq(orders.id, payments.orderId))
      .where(and(gte(payments.createdAt, windowStartUtc), lt(payments.createdAt, windowEndUtc))),
    db
      .select({
        id: orders.id,
        status: orders.status,
      })
      .from(orders)
      .where(toShip),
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

  const moneyByOrder = [...Map.groupBy(paidPaymentRows, (payment) => payment.orderId)].map(
    ([orderId, rows]) => ({
      orderId,
      source: rows[0].source,
      status: rows[0].status,
      amount: sumBy(rows, (row) => row.amount),
    }),
  );

  const paidOrders = moneyByOrder.filter((order) => order.amount > 0);

  const soldOrderIds = paidOrders.flatMap((order) =>
    order.status === "cancelled" ? [] : [order.orderId],
  );

  const pendingPackOrderIds = pendingPackOrders.map((order) => order.id);

  const [paidOrderLineRows, pendingOrderLineRows, pendingTickRows] = yield* Effect.all([
    db
      .select({
        quantity: orderLines.quantity,
        unitPrice: orderLines.unitPrice,
        unitCost: orderLines.unitCost,
        productCost: products.cost,
      })
      .from(orderLines)
      .innerJoin(products, eq(products.id, orderLines.productId))
      .where(inArray(orderLines.orderId, soldOrderIds)),
    db
      .select({ orderId: orderLines.orderId, productId: orderLines.productId })
      .from(orderLines)
      .where(inArray(orderLines.orderId, pendingPackOrderIds)),
    db
      .select({ orderId: packingTicks.orderId, productId: packingTicks.productId })
      .from(packingTicks)
      .where(
        and(inArray(packingTicks.orderId, pendingPackOrderIds), eq(packingTicks.bagged, true)),
      ),
  ]).pipe(dieOnDatabaseError);

  const channelTotals = (bucket: ChannelBucket) => {
    const channelMoney = moneyByOrder.filter((order) => classifyChannel(order.source) === bucket);

    return {
      orders: channelMoney.filter((order) => order.amount > 0).length,
      revenue: sumBy(channelMoney, (order) => order.amount),
    };
  };

  const website = channelTotals("website");
  const messenger = channelTotals("messenger");
  const other = channelTotals("other");
  const paidRevenueTugrik = sumBy(moneyByOrder, (order) => order.amount);
  const paidOrderCount = paidOrders.length;

  const averageOrderValueTugrik =
    paidOrderCount > 0
      ? Math.round(sumBy(paidOrders, (order) => order.amount) / paidOrderCount)
      : 0;

  const costed = paidOrderLineRows.flatMap(({ unitCost, productCost, ...line }) => {
    const cost = unitCost ?? productCost;

    return cost === null ? [] : [{ ...line, cost }];
  });

  const costedLines = costed.length;
  const costedRevenueTugrik = sumBy(costed, (line) => line.quantity * line.unitPrice);
  const costedCogsTugrik = sumBy(costed, (line) => line.quantity * line.cost);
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
    pendingTickRows.map((tick) => `${tick.orderId}:${tick.productId}`),
  );

  const packedCount = pendingPackOrders.filter((order) => {
    const lines = linesByPendingOrder.get(order.id) ?? [];

    return (
      lines.length > 0 && lines.every((line) => baggedTickKeys.has(`${order.id}:${line.productId}`))
    );
  }).length;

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
      ? Result.succeed({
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

  const spendTugrik = sumBy(metaSpendRows, (row) => row.spendTugrik);
  const roas = spendTugrik > 0 ? roundToTwoDecimals(paidRevenueTugrik / spendTugrik) : null;

  const unsentMetaPurchases = unsentRows.find((row) => row.kind === "capi_purchase")?.waiting ?? 0;

  const unsentSms = sumBy(unsentRows, (row) => row.waiting) - unsentMetaPurchases;

  return {
    ubDate,
    windowStartUtc: windowStartUtc.toISOString(),
    windowEndUtc: windowEndUtc.toISOString(),
    paidRevenueTugrik,
    paidOrderCount,
    averageOrderValueTugrik,
    channels: {
      websiteOrders: website.orders,
      websiteRevenueTugrik: website.revenue,
      messengerOrders: messenger.orders,
      messengerRevenueTugrik: messenger.revenue,
      otherOrders: other.orders,
      otherRevenueTugrik: other.revenue,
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
      readyToPackCount: pendingPackOrders.length - packedCount,
      packedCount,
      totalPending: pendingPackOrders.length,
    },
    unmatchedKhanCount: unmatchedKhanRows.length,
    unmatchedKhanAmountTugrik: sumBy(unmatchedKhanRows, (row) => row.amount),
    lowStockFastMovers,
    adSpend: {
      spendUsdCents: sumBy(metaSpendRows, (row) => row.spendUsdCents),
      spendTugrik,
      impressions: sumBy(metaSpendRows, (row) => row.impressions),
      clicks: sumBy(metaSpendRows, (row) => row.clicks),
      roas,
    },
    unsentSms,
    unsentMetaPurchases,
  };
});

type DailyDigest = Effect.Success<ReturnType<typeof buildDailyDigest>>;

export const formatDailyDigestText = (digest: DailyDigest): string => {
  const channelExtra =
    digest.channels.otherOrders > 0 || digest.channels.otherRevenueTugrik !== 0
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

  return { digest, text, idempotencyKey };
});
