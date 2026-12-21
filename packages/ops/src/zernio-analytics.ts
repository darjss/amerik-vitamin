import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { formatTugrik, roundToTwoDecimals, ubTodayStart } from "./ub-time.ts";

const DEFAULT_WINDOW_DAYS = 7;

const MAX_WINDOW_DAYS = 365;

export const ZernioPostId = Schema.NonEmptyString.pipe(Schema.brand("ZernioPostId"));

export type ZernioPostId = typeof ZernioPostId.Type;

export const ZernioPlatform = Schema.Literals(["facebook", "instagram"]);

export type ZernioPlatform = typeof ZernioPlatform.Type;

export const ZernioPostFormat = Schema.Literals(["reel", "post", "carousel"]);

export type ZernioPostFormat = typeof ZernioPostFormat.Type;

export const ZernioPostMetric = Schema.Struct({
  postId: ZernioPostId,
  platform: ZernioPlatform,
  format: ZernioPostFormat,
  title: Schema.NonEmptyString,
  contentTag: Schema.NonEmptyString,
  publishedAt: Schema.NonEmptyString,
  impressions: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  reach: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  clicks: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  dmStarts: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
  conversions: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
  revenueTugrik: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
});

export type ZernioPostMetric = typeof ZernioPostMetric.Type;

export type ZernioPostMetricInput = typeof ZernioPostMetric.Encoded;

export class ZernioAnalyticsError extends Schema.TaggedError<
  ZernioAnalyticsError,
  { readonly brand: unique symbol }
>()("ZernioAnalyticsError", {
  reason: Schema.Literals(["invalid_window", "upstream_failed", "decode_failed"]),
  message: Schema.String,
  status: Schema.optionalKey(Schema.Int),
}) {}

export interface ZernioAnalyticsWindow {
  readonly since: string;
  readonly until: string;
  readonly windowDays: number;
}

export interface ZernioAnalyticsClientApi {
  readonly fetchPostMetrics: (
    window: ZernioAnalyticsWindow,
  ) => Effect.Effect<ReadonlyArray<ZernioPostMetricInput>, ZernioAnalyticsError>;
}

export class ZernioAnalyticsClient extends Context.Service<
  ZernioAnalyticsClient,
  ZernioAnalyticsClientApi
>()("amerik/ops/ZernioAnalyticsClient") {}

export interface RankedZernioPost {
  readonly postId: ZernioPostId;
  readonly platform: ZernioPlatform;
  readonly format: ZernioPostFormat;
  readonly title: string;
  readonly contentTag: string;
  readonly publishedAt: string;
  readonly impressions: number;
  readonly reach: number;
  readonly clicks: number;
  readonly dmStarts: number;
  readonly conversions: number;
  readonly revenueTugrik: number;
  readonly clickThroughRatePct: number;
  readonly zeroConversions: boolean;
}

export interface ZernioContentTagSummary {
  readonly contentTag: string;
  readonly postCount: number;
  readonly impressions: number;
  readonly reach: number;
  readonly clicks: number;
  readonly dmStarts: number;
  readonly conversions: number;
  readonly revenueTugrik: number;
  readonly zeroConversionPostCount: number;
}

export interface ZernioPerformanceTotals {
  readonly postCount: number;
  readonly impressions: number;
  readonly reach: number;
  readonly clicks: number;
  readonly dmStarts: number;
  readonly conversions: number;
  readonly revenueTugrik: number;
  readonly clickThroughRatePct: number;
  readonly dmToConversionPct: number | null;
}

export interface ZernioPerformanceSummary {
  readonly windowDays: number;
  readonly sinceUbDate: string;
  readonly untilUbDate: string;
  readonly totals: ZernioPerformanceTotals;
  readonly topPerformers: ReadonlyArray<RankedZernioPost>;
  readonly byContentTag: ReadonlyArray<ZernioContentTagSummary>;
  readonly zeroConversionPosts: ReadonlyArray<RankedZernioPost>;
}

const decodeMetrics = Schema.decodeUnknownEffect(Schema.Array(ZernioPostMetric));

const computeRatePct = (numerator: number, denominator: number): number =>
  denominator > 0 ? roundToTwoDecimals((numerator / denominator) * 100) : 0;

export const summarizeZernioPerformance = Effect.fn("Ops.summarizeZernioPerformance")(
  function* summarizeZernioPerformance(
    windowDays: number = DEFAULT_WINDOW_DAYS,
    referenceDate?: DateTime.Utc,
  ) {
    yield* Effect.succeed(windowDays).pipe(
      Effect.filterOrFail(
        (days) => Number.isInteger(days) && days >= 1 && days <= MAX_WINDOW_DAYS,
        (days) =>
          new ZernioAnalyticsError({
            reason: "invalid_window",
            message: `windowDays must be an integer between 1 and ${MAX_WINDOW_DAYS}, got ${days}`,
          }),
      ),
    );

    const now = referenceDate ?? (yield* DateTime.now);
    const todayUb = ubTodayStart(now);
    const untilUb = DateTime.subtract(todayUb, { days: 1 });
    const sinceUb = DateTime.subtract(todayUb, { days: windowDays });
    const sinceUbDate = DateTime.formatIsoDate(sinceUb);
    const untilUbDate = DateTime.formatIsoDate(untilUb);

    const client = yield* ZernioAnalyticsClient;

    const rawRows = yield* client.fetchPostMetrics({
      since: sinceUbDate,
      until: untilUbDate,
      windowDays,
    });

    const decodedRows = yield* decodeMetrics(rawRows).pipe(
      Effect.mapError(
        (error) =>
          new ZernioAnalyticsError({
            reason: "decode_failed",
            message: `Invalid Zernio post metrics payload: ${error.message}`,
          }),
      ),
    );

    const normalizedPosts: ReadonlyArray<RankedZernioPost> = decodedRows.map((row) => {
      const dmStarts = row.dmStarts ?? 0;
      const conversions = row.conversions ?? 0;
      const revenueTugrik = row.revenueTugrik ?? 0;

      return {
        postId: row.postId,
        platform: row.platform,
        format: row.format,
        title: row.title,
        contentTag: row.contentTag,
        publishedAt: row.publishedAt,
        impressions: row.impressions,
        reach: row.reach,
        clicks: row.clicks,
        dmStarts,
        conversions,
        revenueTugrik,
        clickThroughRatePct: computeRatePct(row.clicks, row.impressions),
        zeroConversions: conversions === 0,
      };
    });

    const topPerformers = normalizedPosts.toSorted(
      (a, b) =>
        b.conversions - a.conversions ||
        b.dmStarts - a.dmStarts ||
        b.clicks - a.clicks ||
        b.reach - a.reach ||
        a.postId.localeCompare(b.postId, "en"),
    );

    const zeroConversionPosts = normalizedPosts
      .filter((post) => post.zeroConversions)
      .toSorted((a, b) => b.impressions - a.impressions || a.postId.localeCompare(b.postId, "en"));

    const tagTotals = new Map<
      string,
      {
        postCount: number;
        impressions: number;
        reach: number;
        clicks: number;
        dmStarts: number;
        conversions: number;
        revenueTugrik: number;
        zeroConversionPostCount: number;
      }
    >();

    let totalImpressions = 0;
    let totalReach = 0;
    let totalClicks = 0;
    let totalDmStarts = 0;
    let totalConversions = 0;
    let totalRevenueTugrik = 0;

    for (const post of normalizedPosts) {
      totalImpressions += post.impressions;
      totalReach += post.reach;
      totalClicks += post.clicks;
      totalDmStarts += post.dmStarts;
      totalConversions += post.conversions;
      totalRevenueTugrik += post.revenueTugrik;

      const existing = tagTotals.get(post.contentTag) ?? {
        postCount: 0,
        impressions: 0,
        reach: 0,
        clicks: 0,
        dmStarts: 0,
        conversions: 0,
        revenueTugrik: 0,
        zeroConversionPostCount: 0,
      };

      existing.postCount += 1;
      existing.impressions += post.impressions;
      existing.reach += post.reach;
      existing.clicks += post.clicks;
      existing.dmStarts += post.dmStarts;
      existing.conversions += post.conversions;
      existing.revenueTugrik += post.revenueTugrik;
      existing.zeroConversionPostCount += post.zeroConversions ? 1 : 0;

      tagTotals.set(post.contentTag, existing);
    }

    const byContentTag: ReadonlyArray<ZernioContentTagSummary> = Array.from(tagTotals.entries())
      .map(([contentTag, agg]) => ({
        contentTag,
        ...agg,
      }))
      .toSorted(
        (a, b) =>
          b.conversions - a.conversions ||
          b.dmStarts - a.dmStarts ||
          b.clicks - a.clicks ||
          a.contentTag.localeCompare(b.contentTag, "en"),
      );

    return {
      windowDays,
      sinceUbDate,
      untilUbDate,
      totals: {
        postCount: normalizedPosts.length,
        impressions: totalImpressions,
        reach: totalReach,
        clicks: totalClicks,
        dmStarts: totalDmStarts,
        conversions: totalConversions,
        revenueTugrik: totalRevenueTugrik,
        clickThroughRatePct: computeRatePct(totalClicks, totalImpressions),
        dmToConversionPct:
          totalDmStarts > 0 ? roundToTwoDecimals((totalConversions / totalDmStarts) * 100) : null,
      },
      topPerformers,
      byContentTag,
      zeroConversionPosts,
    } satisfies ZernioPerformanceSummary;
  },
);

export const formatZernioSummaryText = (summary: ZernioPerformanceSummary): string => {
  const header = [
    `Zernio контентын тайлан · ${summary.sinceUbDate}–${summary.untilUbDate} (${summary.windowDays} хоног, УБ)`,
    `Нийт ${summary.totals.postCount} пост · Үзэлт ${summary.totals.impressions} · Хүрсэн ${summary.totals.reach} · Дарсан ${summary.totals.clicks} · DM ${summary.totals.dmStarts} · Захиалга ${summary.totals.conversions} (${formatTugrik(summary.totals.revenueTugrik)})`,
  ];

  const topLines =
    summary.topPerformers.length === 0
      ? ["Нийтлэгдсэн контент бүртгэгдээгүй."]
      : [
          "Шилдэг гүйцэтгэл:",
          ...summary.topPerformers
            .slice(0, 5)
            .map(
              (post) =>
                `- [${post.contentTag}] ${post.title}: ${post.conversions} захиалга · ${post.dmStarts} DM · ${post.clicks} дарсан`,
            ),
        ];

  const zeroLine =
    summary.zeroConversionPosts.length > 0
      ? `Захиалга авчраагүй пост: ${summary.zeroConversionPosts.length}`
      : "Захиалга авчраагүй пост: 0";

  return [...header, ...topLines, zeroLine].join("\n");
};
