import { findProducts, liveSearchTerms } from "@amerik/db";
import * as Effect from "effect/Effect";

import { firstSearchLetters, indexSearchTerms, readSearch } from "./search-reader";
import { sold30Since } from "./sold30";

export const searchWithIndex = Effect.fn("searchWithIndex")(function* searchWithIndex(
  index: ReturnType<typeof indexSearchTerms>,
  query: string,
  limit?: number,
) {
  const reading = readSearch(index, query);
  const searchesAll = query.trim() === "";
  const coreCount = reading.groups.filter((group) => group.core).length;
  const everyGroup = reading.groups.length;

  const rows =
    everyGroup === 0 && !searchesAll
      ? []
      : yield* findProducts({
          text: query.trim().toLowerCase(),
          groups: reading.groups,
          amounts: reading.amounts,
          since: yield* sold30Since(),
          limit,
        });

  const [best] = rows;
  const needed = Math.max(1, coreCount - 1);

  const isAnswer =
    best !== undefined &&
    (coreCount === 0 ? best.allMatched === everyGroup : best.coreMatched >= needed);

  return {
    reading,
    products: isAnswer
      ? rows.flatMap(({ coreMatched, allMatched, ...product }) =>
          coreMatched === best.coreMatched && allMatched === best.allMatched ? [product] : [],
        )
      : [],
  };
});

export const findStoreProducts = Effect.fn("findStoreProducts")(function* findStoreProducts(
  query: string,
  limit?: number,
) {
  const terms = yield* liveSearchTerms(firstSearchLetters(query));

  return yield* searchWithIndex(indexSearchTerms(terms), query, limit);
});
