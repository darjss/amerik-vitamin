"use server";

import { LogStoreSearch } from "@amerik/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { StoreClient } from "../api/binding";
import { runServerEffect } from "../api/server-rpc";

export async function searchResults(query: string, strength: string | null) {
  const [products, { toSearchResults }] = await Promise.all([
    runServerEffect(StoreClient.use((api) => api.searchStoreProducts({ query }))),
    import("../lib/search-results"),
  ]);

  return toSearchResults(query, strength, products);
}

export async function logSearch(search: typeof LogStoreSearch.Encoded) {
  await runServerEffect(
    Schema.decodeUnknownEffect(LogStoreSearch)(search).pipe(
      Effect.orDie,
      Effect.flatMap((decoded) => StoreClient.use((api) => api.logStoreSearch(decoded))),
    ),
  );
}
