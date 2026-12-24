"use server";

import { ApiClient } from "@amerik/sdk";

import { runServerEffect } from "../api/server-rpc";

export async function searchResults(query: string) {
  const [products, { toSearchResults }] = await Promise.all([
    runServerEffect(ApiClient.use((api) => api.searchStoreProducts({ query }))),
    import("../lib/search-results"),
  ]);

  return toSearchResults(query, products);
}
