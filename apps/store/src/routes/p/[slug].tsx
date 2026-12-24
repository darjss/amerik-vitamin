import type { RoutePreloadFuncArgs } from "@solidjs/router";

import { ProductPage } from "../../components/ProductPage";
import { readProductFrame } from "../../frames/reads";

export const route = {
  preload: ({ params }: RoutePreloadFuncArgs) => readProductFrame(params.slug ?? ""),
};

export default function ProductDetailPage() {
  return <ProductPage />;
}
