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
