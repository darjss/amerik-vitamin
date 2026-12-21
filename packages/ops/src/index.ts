export {
  IsoDate,
  MetaAdsClient,
  MetaAdsSyncError,
  MetaCampaignId,
  MetaDateRange,
  MetaInsightRow,
  syncMetaAdSpend,
} from "./ad-spend-sync.ts";

export type {
  MetaAdSpendSyncResult,
  MetaAdsClientApi,
  MetaInsightRowInput,
} from "./ad-spend-sync.ts";

export { buildWeeklyBuyPlan, enqueueWeeklyBuyPlan, formatWeeklyBuyPlanText } from "./buy-plan.ts";

export type {
  BuildWeeklyBuyPlanOptions,
  BuyPlanItem,
  BuyPlanPriority,
  EnqueuedWeeklyBuyPlan,
  WeeklyBuyPlan,
} from "./buy-plan.ts";

export { buildDailyDigest, enqueueDailyDigest, formatDailyDigestText } from "./daily-digest.ts";

export type {
  AdSpendSummary,
  ChannelSplitSummary,
  DailyDigest,
  EnqueuedDailyDigest,
  LowStockFastMover,
  MarginSummary,
  PendingPacksSummary,
} from "./daily-digest.ts";

export {
  auditCatalogGap,
  LegacyCatalogRow,
  reconcileCatalog,
  readLegacyCatalogFromDb,
} from "./reconcile-catalog.ts";

export type {
  CatalogGapReport,
  MissingCostEntry,
  MissingSkuEntry,
  MissingWeightEntry,
  ReconcileCatalogOptions,
  ReconcileCatalogResult,
  SlugRedirectEntry,
} from "./reconcile-catalog.ts";

export { importAndVerifyLegacySnapshot, verifyLegacyParity } from "./verify-legacy-import.ts";

export type {
  EntityParity,
  LegacyImportSummary,
  LegacyParityReport,
  LineParity,
} from "./verify-legacy-import.ts";

export {
  formatZernioSummaryText,
  summarizeZernioPerformance,
  ZernioAnalyticsClient,
  ZernioAnalyticsError,
  ZernioPlatform,
  ZernioPostFormat,
  ZernioPostId,
  ZernioPostMetric,
} from "./zernio-analytics.ts";

export type {
  RankedZernioPost,
  ZernioAnalyticsClientApi,
  ZernioAnalyticsWindow,
  ZernioContentTagSummary,
  ZernioPerformanceSummary,
  ZernioPerformanceTotals,
  ZernioPostMetricInput,
} from "./zernio-analytics.ts";
