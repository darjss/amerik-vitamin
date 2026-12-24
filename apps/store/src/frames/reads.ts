import { query } from "@solidjs/router";

import { catalogFrame } from "./catalog-frame";
import { productDetailFrame } from "./product-detail-frame";

export const readCatalogFrame = query(catalogFrame, "catalog-frame");

export const readProductFrame = query(productDetailFrame, "product-frame");
