import { AdSpendDailyId, newId } from "@amerik/contracts";
import { Database, schema, transaction } from "@amerik/db";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

const { adSpendDaily } = schema;

const META_PLATFORM = "meta";

export const IsoDate = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u));

export type IsoDate = typeof IsoDate.Type;

export const MetaCampaignId = Schema.NonEmptyString.pipe(Schema.brand("MetaCampaignId"));

export type MetaCampaignId = typeof MetaCampaignId.Type;

export const MetaInsightRow = Schema.Struct({
  day: IsoDate,
  campaignId: MetaCampaignId,
  campaignName: Schema.NonEmptyString,
  spendUsd: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
  impressions: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  clicks: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});

export type MetaInsightRow = typeof MetaInsightRow.Type;

export type MetaInsightRowInput = typeof MetaInsightRow.Encoded;

export const MetaDateRange = Schema.Struct({
  since: IsoDate,
  until: IsoDate,
});

export type MetaDateRange = typeof MetaDateRange.Type;

export class MetaAdsSyncError extends Schema.TaggedError<
  MetaAdsSyncError,
  { readonly brand: unique symbol }
>()("MetaAdsSyncError", {
  reason: Schema.Literals(["invalid_range", "invalid_fx_rate", "upstream_failed", "decode_failed"]),
  message: Schema.String,
  status: Schema.optionalKey(Schema.Int),
}) {}

export interface MetaAdsClientApi {
  readonly fetchDailyInsights: (
    range: MetaDateRange,
  ) => Effect.Effect<ReadonlyArray<MetaInsightRowInput>, MetaAdsSyncError>;
}

export class MetaAdsClient extends Context.Service<MetaAdsClient, MetaAdsClientApi>()(
  "amerik/ops/MetaAdsClient",
) {}

export interface MetaAdSpendSyncResult {
  readonly since: string;
  readonly until: string;
  readonly fxMntPerUsd: number;
  readonly syncedRows: number;
  readonly totalSpendUsdCents: number;
  readonly totalSpendTugrik: number;
  readonly totalImpressions: number;
  readonly totalClicks: number;
  readonly syncedAt: string;
}

const decodeDateRange = Schema.decodeUnknownEffect(MetaDateRange);

const decodeInsightRows = Schema.decodeUnknownEffect(Schema.Array(MetaInsightRow));

const toUsdCents = (spendUsd: number): number => Math.round(spendUsd * 100);

const toTugrik = (spendUsdCents: number, fxMntPerUsd: number): number =>
  Math.round((spendUsdCents * fxMntPerUsd) / 100);

export const syncMetaAdSpend = Effect.fn("Ops.syncMetaAdSpend")(function* syncMetaAdSpend(
  range: { readonly since: string; readonly until: string },
  fxMntPerUsd: number,
) {
  const validatedRange = yield* decodeDateRange(range).pipe(
    Effect.mapError(
      (error) =>
        new MetaAdsSyncError({
          reason: "invalid_range",
          message: `Invalid Meta date range: ${error.message}`,
        }),
    ),
    Effect.filterOrFail(
      (parsed) => parsed.since <= parsed.until,
      (parsed) =>
        new MetaAdsSyncError({
          reason: "invalid_range",
          message: `since (${parsed.since}) must be on or before until (${parsed.until})`,
        }),
    ),
  );

  yield* Effect.succeed(fxMntPerUsd).pipe(
    Effect.filterOrFail(
      (rate) => Number.isFinite(rate) && rate > 0,
      () =>
        new MetaAdsSyncError({
          reason: "invalid_fx_rate",
          message: `FX rate MNT/USD must be a positive finite number, got ${fxMntPerUsd}`,
        }),
    ),
  );

  const client = yield* MetaAdsClient;
  const rawRows = yield* client.fetchDailyInsights(validatedRange);

  const decodedRows = yield* decodeInsightRows(rawRows).pipe(
    Effect.mapError(
      (error) =>
        new MetaAdsSyncError({
          reason: "decode_failed",
          message: `Invalid Meta insight payload: ${error.message}`,
        }),
    ),
  );

  const syncedAt = DateTime.toDateUtc(yield* DateTime.now);

  const preparedRows = decodedRows.map((row) => {
    const spendUsdCents = toUsdCents(row.spendUsd);
    const spendTugrik = toTugrik(spendUsdCents, fxMntPerUsd);

    return {
      day: row.day,
      campaignId: row.campaignId,
      campaignName: row.campaignName,
      spendUsdCents,
      spendTugrik,
      impressions: row.impressions,
      clicks: row.clicks,
    };
  });

  yield* Effect.gen(function* upsertSpendRows() {
    const db = yield* Database;

    yield* Effect.forEach(preparedRows, (row) =>
      Effect.gen(function* upsertOneRow() {
        const rowId = yield* newId(AdSpendDailyId);

        yield* db
          .insert(adSpendDaily)
          .values({
            id: rowId,
            day: row.day,
            platform: META_PLATFORM,
            campaignId: row.campaignId,
            campaignName: row.campaignName,
            spendUsdCents: row.spendUsdCents,
            spendTugrik: row.spendTugrik,
            impressions: row.impressions,
            clicks: row.clicks,
            syncedAt,
          })
          .onConflictDoUpdate({
            target: [adSpendDaily.day, adSpendDaily.platform, adSpendDaily.campaignId],
            set: {
              campaignName: row.campaignName,
              spendUsdCents: row.spendUsdCents,
              spendTugrik: row.spendTugrik,
              impressions: row.impressions,
              clicks: row.clicks,
              syncedAt,
            },
          });
      }),
    );
  }).pipe(transaction);

  const totalSpendUsdCents = preparedRows.reduce((acc, row) => acc + row.spendUsdCents, 0);
  const totalSpendTugrik = preparedRows.reduce((acc, row) => acc + row.spendTugrik, 0);
  const totalImpressions = preparedRows.reduce((acc, row) => acc + row.impressions, 0);
  const totalClicks = preparedRows.reduce((acc, row) => acc + row.clicks, 0);

  return {
    since: validatedRange.since,
    until: validatedRange.until,
    fxMntPerUsd,
    syncedRows: preparedRows.length,
    totalSpendUsdCents,
    totalSpendTugrik,
    totalImpressions,
    totalClicks,
    syncedAt: syncedAt.toISOString(),
  } satisfies MetaAdSpendSyncResult;
});
