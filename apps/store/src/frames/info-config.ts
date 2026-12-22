"use server";

import { fetchStoreCatalog } from "../api/store-read";
import { isBeforeCutoffNow } from "./server-time";

export async function fetchPublicStoreInfo() {
  const catalog = await fetchStoreCatalog();

  return {
    storeConfig: catalog.storeConfig,
    beforeCutoff: isBeforeCutoffNow(catalog.storeConfig),
  };
}
