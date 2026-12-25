import type { RoutePreloadFuncArgs } from "@solidjs/router";

import { CatalogFrameView } from "../components/CatalogFrameView";
import { readCatalogFrame, shelfInput } from "../frames/reads";
import "../styles/scenes.css";

export const route = {
  preload: ({ location }: RoutePreloadFuncArgs) => readCatalogFrame(shelfInput(location)),
};

export default function StoreHome() {
  return <CatalogFrameView />;
}
