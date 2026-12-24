"use server";

import { LogStoreSearch } from "@amerik/contracts";
import { ApiClient } from "@amerik/sdk";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { runServerEffect } from "../api/server-rpc";

export async function searchResults(query: string, strength: string | null) {
  const [products, { toSearchResults }] = await Promise.all([
    runServerEffect(ApiClient.use((api) => api.searchStoreProducts({ query }))),
    import("../lib/search-results"),
  ]);

  return toSearchResults(query, strength, products);
}

export async function logSearch(search: typeof LogStoreSearch.Encoded) {
  await runServerEffect(
    Schema.decodeUnknownEffect(LogStoreSearch)(search).pipe(
      Effect.orDie,
      Effect.flatMap((decoded) => ApiClient.use((api) => api.logStoreSearch(decoded))),
    ),
  );
}
