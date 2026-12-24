import { query } from "@solidjs/router";

import { catalogFrame } from "./catalog-frame";
import { productDetailFrame } from "./product-detail-frame";
import { shelfPhotos } from "./store-actions";

export const readCatalogFrame = query(catalogFrame, "catalog-frame");

export const readShelfPhotos = query(shelfPhotos, "shelf-photos");

export const readProductFrame = query(productDetailFrame, "product-frame");
