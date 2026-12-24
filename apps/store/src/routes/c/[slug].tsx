import type { RoutePreloadFuncArgs } from "@solidjs/router";
import { useParams } from "@solidjs/router";

import { CatalogFrameView } from "../../components/CatalogFrameView";
import { readCatalogFrame } from "../../frames/reads";

export const route = {
  preload: ({ params, location }: RoutePreloadFuncArgs) =>
    readCatalogFrame({
      activeCategorySlug: params.slug ?? null,
      activeBrandSlug: null,
      page: Number(location.query.page ?? 1),
    }),
};

export default function CategoryPage() {
  const params = useParams();

  return <CatalogFrameView activeCategorySlug={params.slug} />;
}
