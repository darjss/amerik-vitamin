import type { RoutePreloadFuncArgs } from "@solidjs/router";

import { CatalogFrameView } from "../components/CatalogFrameView";
import { readCatalogFrame } from "../frames/reads";

export const route = {
  preload: ({ location }: RoutePreloadFuncArgs) =>
    readCatalogFrame({
      activeCategorySlug: null,
      activeBrandSlug: null,
      page: Number(location.query.page ?? 1),
    }),
};

export default function StoreHome() {
  return <CatalogFrameView />;
}
