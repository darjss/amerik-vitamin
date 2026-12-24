import { CatalogFrameView } from "../components/CatalogFrameView";
import { NO_SUCH_SHELF } from "../lib/collections";

export default function MissingPage() {
  return <CatalogFrameView activeCategorySlug={NO_SUCH_SHELF} />;
}
