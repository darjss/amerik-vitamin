import type { ProductId } from "@amerik/contracts";
import { Database, dieOnDatabaseError, notify, schema, transaction } from "@amerik/db";
import { and, asc, eq, gte, isNotNull, isNull, lt, lte, sum } from "drizzle-orm";
import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Result from "effect/Result";

import {
  formatTugrik,
  roundToOneDecimal,
  roundToTwoDecimals,
  toUbZoned,
  ubIsoWeek,
} from "./ub-time.ts";

const { brands, products, stockMoves, supplierOrderLines, supplierOrders } = schema;

const DEFAULT_TARGET_RUNWAY_DAYS = 45;

const DEFAULT_LEAD_TIME_DAYS = 21;

const VELOCITY_WINDOW_DAYS = 30;

const BUY_PLAN_MAX_TEXT_ITEMS = 15;

export type BuyPlanPriority = "urgent" | "soon" | "watch";

export interface BuildWeeklyBuyPlanOptions {
  readonly targetRunwayDays?: number;
  readonly leadTimeDays?: number;
  readonly referenceDate?: DateTime.Utc;
}

export interface BuyPlanItem {
  readonly productId: ProductId;
  readonly brand: string;
  readonly name: string;
  readonly nameMn: string;
  readonly stockOnHand: number;
  readonly inboundQty: number;
  readonly projectedStock: number;
  readonly sold30: number;
  readonly dailyVelocity: number;
  readonly currentRunwayDays: number;
  readonly projectedRunwayDays: number;
  readonly recommendedReorderQty: number;
  readonly unitCostTugrik: number | null;
  readonly estimatedLandedCostTugrik: number | null;
  readonly priority: BuyPlanPriority;
}

export interface WeeklyBuyPlan {
  readonly isoWeek: string;
  readonly generatedAtUbDate: string;
  readonly targetRunwayDays: number;
  readonly leadTimeDays: number;
  readonly totalItems: number;
  readonly urgentCount: number;
  readonly soonCount: number;
  readonly watchCount: number;
  readonly totalRecommendedUnits: number;
  readonly totalKnownLandedCostTugrik: number;
  readonly unknownCostItemCount: number;
  readonly items: ReadonlyArray<BuyPlanItem>;
}

export interface EnqueuedWeeklyBuyPlan {
  readonly plan: WeeklyBuyPlan;
  readonly text: string;
  readonly idempotencyKey: string;
}

const priorityRank = (priority: BuyPlanPriority): number =>
  Match.value(priority).pipe(
    Match.when("urgent", () => 0),
    Match.when("soon", () => 1),
    Match.when("watch", () => 2),
    Match.exhaustive,
  );

const priorityLabelMn = (priority: BuyPlanPriority): string =>
  Match.value(priority).pipe(
    Match.when("urgent", () => "[ЯАРАЛТАЙ]"),
    Match.when("soon", () => "[УДАХГҮЙ]"),
    Match.when("watch", () => "[АНХААРАХ]"),
    Match.exhaustive,
  );

const classifyPriority = (
  stockOnHand: number,
  projectedRunwayDays: number,
  recommendedReorderQty: number,
  leadTimeDays: number,
): BuyPlanPriority => {
  const urgentThreshold = leadTimeDays / 3;
  const soonThreshold = (leadTimeDays * 2) / 3;

  return (stockOnHand <= 0 && recommendedReorderQty > 0) || projectedRunwayDays < urgentThreshold
    ? "urgent"
    : projectedRunwayDays < soonThreshold
      ? "soon"
      : "watch";
};

export const buildWeeklyBuyPlan = Effect.fn("Ops.buildWeeklyBuyPlan")(function* buildWeeklyBuyPlan(
  options?: BuildWeeklyBuyPlanOptions,
) {
  const db = yield* Database;
  const targetRunwayDays = options?.targetRunwayDays ?? DEFAULT_TARGET_RUNWAY_DAYS;
  const leadTimeDays = options?.leadTimeDays ?? DEFAULT_LEAD_TIME_DAYS;
  const now = options?.referenceDate ?? (yield* DateTime.now);
  const nowUtc = DateTime.toDateUtc(now);
  const since30dUtc = DateTime.toDateUtc(DateTime.subtract(now, { days: VELOCITY_WINDOW_DAYS }));
  const isoWeek = ubIsoWeek(now);
  const generatedAtUbDate = DateTime.formatIsoDate(toUbZoned(now));

  const [activeProductRows, sold30Rows, openInboundRows] = yield* Effect.all([
    db
      .select({
        id: products.id,
        brand: brands.name,
        name: products.name,
        nameMn: products.nameMn,
        stock: products.stock,
        cost: products.cost,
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
          gte(stockMoves.createdAt, since30dUtc),
          lte(stockMoves.createdAt, nowUtc),
        ),
      )
      .groupBy(stockMoves.productId),
    db
      .select({
        productId: supplierOrderLines.productId,
        qty: supplierOrderLines.qty,
        received: supplierOrderLines.received,
      })
      .from(supplierOrderLines)
      .innerJoin(supplierOrders, eq(supplierOrders.id, supplierOrderLines.orderId))
      .where(
        and(
          isNotNull(supplierOrderLines.productId),
          isNull(supplierOrderLines.closedAt),
          lt(supplierOrderLines.received, supplierOrderLines.qty),
        ),
      ),
  ]).pipe(dieOnDatabaseError);

  const sold30ByProduct = new Map<ProductId, number>(
    sold30Rows.map((row) => [row.productId, Math.max(0, -(row.change ?? 0))]),
  );

  const inboundByProduct = new Map<ProductId, number>();

  for (const row of openInboundRows) {
    const remaining = Math.max(0, row.qty - row.received);

    Option.fromNullishOr(row.productId).pipe(
      Option.match({
        onNone: () => undefined,
        onSome: (productId) => {
          inboundByProduct.set(productId, (inboundByProduct.get(productId) ?? 0) + remaining);
        },
      }),
    );
  }

  const items = Arr.filterMap(activeProductRows, (product) => {
    const sold30 = sold30ByProduct.get(product.id) ?? 0;
    const stockOnHand = product.stock;
    const inboundQty = inboundByProduct.get(product.id) ?? 0;
    const dailyVelocity = sold30 / VELOCITY_WINDOW_DAYS;
    const projectedStock = (stockOnHand ?? 0) + inboundQty;

    const rawCurrentRunway =
      stockOnHand === null || dailyVelocity <= 0
        ? Number.POSITIVE_INFINITY
        : stockOnHand <= 0
          ? 0
          : stockOnHand / dailyVelocity;

    const rawProjectedRunway =
      stockOnHand === null || dailyVelocity <= 0
        ? Number.POSITIVE_INFINITY
        : projectedStock <= 0
          ? 0
          : projectedStock / dailyVelocity;

    const shouldInclude =
      sold30 > 0 && stockOnHand !== null && (rawProjectedRunway < leadTimeDays || stockOnHand <= 0);

    const recommendedReorderQty = shouldInclude
      ? Math.max(0, Math.ceil(dailyVelocity * targetRunwayDays - projectedStock))
      : 0;

    const estimatedLandedCostTugrik =
      product.cost === null ? null : product.cost * recommendedReorderQty;

    return shouldInclude
      ? Result.succeed<BuyPlanItem>({
          productId: product.id,
          brand: product.brand,
          name: product.name,
          nameMn: product.nameMn,
          stockOnHand,
          inboundQty,
          projectedStock,
          sold30,
          dailyVelocity: roundToTwoDecimals(dailyVelocity),
          currentRunwayDays: roundToOneDecimal(rawCurrentRunway),
          projectedRunwayDays: roundToOneDecimal(rawProjectedRunway),
          recommendedReorderQty,
          unitCostTugrik: product.cost,
          estimatedLandedCostTugrik,
          priority: classifyPriority(
            stockOnHand,
            rawProjectedRunway,
            recommendedReorderQty,
            leadTimeDays,
          ),
        })
      : Result.failVoid;
  }).toSorted(
    (a, b) =>
      priorityRank(a.priority) - priorityRank(b.priority) ||
      a.projectedRunwayDays - b.projectedRunwayDays ||
      b.sold30 - a.sold30 ||
      a.name.localeCompare(b.name, "en"),
  );

  let urgentCount = 0;
  let soonCount = 0;
  let watchCount = 0;
  let totalRecommendedUnits = 0;
  let totalKnownLandedCostTugrik = 0;
  let unknownCostItemCount = 0;

  for (const item of items) {
    urgentCount += item.priority === "urgent" ? 1 : 0;
    soonCount += item.priority === "soon" ? 1 : 0;
    watchCount += item.priority === "watch" ? 1 : 0;
    totalRecommendedUnits += item.recommendedReorderQty;
    totalKnownLandedCostTugrik += item.estimatedLandedCostTugrik ?? 0;
    unknownCostItemCount += item.estimatedLandedCostTugrik === null ? 1 : 0;
  }

  return {
    isoWeek,
    generatedAtUbDate,
    targetRunwayDays,
    leadTimeDays,
    totalItems: items.length,
    urgentCount,
    soonCount,
    watchCount,
    totalRecommendedUnits,
    totalKnownLandedCostTugrik,
    unknownCostItemCount,
    items,
  } satisfies WeeklyBuyPlan;
});

export const formatWeeklyBuyPlanText = (plan: WeeklyBuyPlan): string => {
  const unknownNote =
    plan.unknownCostItemCount > 0
      ? ` (+ ${plan.unknownCostItemCount} барааны өртөг тодорхойгүй)`
      : "";

  const headerLines = [
    `Долоо хоногийн татан авалтын санал · ${plan.isoWeek} (УБ ${plan.generatedAtUbDate})`,
    "Эзний зөвшөөрөл шаардлагатай (нийлүүлэгч рүү автоматаар захиалахгүй).",
    `Нийт: ${plan.totalItems} бараа (Яаралтай ${plan.urgentCount} · Удахгүй ${plan.soonCount} · Анхаарах ${plan.watchCount})`,
    `Санал болгож буй тоо: ${plan.totalRecommendedUnits}ш · Мэдэгдэж буй өртөг: ${formatTugrik(plan.totalKnownLandedCostTugrik)}${unknownNote}`,
  ];

  const displayedItems = plan.items.slice(0, BUY_PLAN_MAX_TEXT_ITEMS);

  const itemLines =
    displayedItems.length === 0
      ? ["Дахин татан авах шаардлагатай бараа одоогоор алга."]
      : displayedItems.map((item) => {
          const costText =
            item.estimatedLandedCostTugrik === null
              ? "өртөг тодорхойгүй"
              : formatTugrik(item.estimatedLandedCostTugrik);

          return `${priorityLabelMn(item.priority)} ${item.name} · нөөц ${item.stockOnHand}+замд ${item.inboundQty} · ${item.projectedRunwayDays.toFixed(1)}х · авах ${item.recommendedReorderQty}ш (${costText})`;
        });

  const overflowLine =
    plan.items.length > BUY_PLAN_MAX_TEXT_ITEMS
      ? [`... ба бусад ${plan.items.length - BUY_PLAN_MAX_TEXT_ITEMS} бараа.`]
      : [];

  return [...headerLines, ...itemLines, ...overflowLine].join("\n");
};

export const enqueueWeeklyBuyPlan = Effect.fn("Ops.enqueueWeeklyBuyPlan")(
  function* enqueueWeeklyBuyPlan(options?: BuildWeeklyBuyPlanOptions) {
    const plan = yield* buildWeeklyBuyPlan(options);
    const text = formatWeeklyBuyPlanText(plan);
    const idempotencyKey = `buy-plan:${plan.isoWeek}`;

    yield* notify("daily_digest", text, {
      idempotencyKey,
      payload: { type: "weekly_buy_plan", ...plan },
    }).pipe(transaction);

    return { plan, text, idempotencyKey } satisfies EnqueuedWeeklyBuyPlan;
  },
);
