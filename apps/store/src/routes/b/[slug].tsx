import { useParams } from "@solidjs/router";

import { CatalogFrameView } from "../../components/CatalogFrameView";

export default function BrandPage() {
  const params = useParams();

  return <CatalogFrameView activeBrandSlug={params.slug} />;
}
