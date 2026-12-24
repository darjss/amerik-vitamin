import type { BrowseProducts } from "@amerik/contracts";
import { findProductPage } from "@amerik/db";
import * as Effect from "effect/Effect";

import { findStoreProducts } from "./product-search";
import { sold30Since } from "./sold30";

const EVERY_MATCH = 5000;

export const browseProducts = Effect.fn("browseProducts")(function* browseProducts(
  input: BrowseProducts,
) {
  const query = input.query?.trim() ?? "";
  const found = query === "" ? [] : (yield* findStoreProducts(query, EVERY_MATCH)).products;

  return yield* findProductPage({
    ...input,
    found: found.map(({ id }) => id),
    since: yield* sold30Since(),
  });
});
