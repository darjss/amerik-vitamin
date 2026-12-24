import { CatalogFrameView } from "../components/CatalogFrameView";
import { readCatalogFrame } from "../frames/reads";

export const route = {
  preload: () => readCatalogFrame({ activeCategorySlug: null, activeBrandSlug: null, page: 1 }),
};

export default function StoreHome() {
  return <CatalogFrameView />;
}
