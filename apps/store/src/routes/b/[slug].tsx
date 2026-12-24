import type { RoutePreloadFuncArgs } from "@solidjs/router";
import { useParams } from "@solidjs/router";

import { CatalogFrameView } from "../../components/CatalogFrameView";
import { readCatalogFrame, shelfInput } from "../../frames/reads";

export const route = {
  preload: ({ params, location }: RoutePreloadFuncArgs) =>
    readCatalogFrame(shelfInput(location, undefined, params.slug)),
};

export default function BrandPage() {
  const params = useParams();

  return <CatalogFrameView activeBrandSlug={params.slug} />;
}
