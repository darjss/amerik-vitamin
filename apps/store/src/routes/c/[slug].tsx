import { useParams } from "@solidjs/router";

import { CatalogFrameView } from "../../components/CatalogFrameView";

export default function CategoryPage() {
  const params = useParams();

  return <CatalogFrameView activeCategorySlug={params.slug} />;
}
