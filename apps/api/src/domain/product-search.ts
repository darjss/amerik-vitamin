import { findProducts, liveSearchTerms } from "@amerik/db";
import * as Effect from "effect/Effect";
import * as Struct from "effect/Struct";

import { firstSearchLetters, indexSearchTerms, productNamed, readSearch } from "./search-reader";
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
  const text = query.trim().toLowerCase();
  const since = yield* sold30Since();
  const productId = productNamed(index, query);

  const named =
    productId === undefined
      ? []
      : yield* findProducts({ text, groups: [], amounts: [], since, productId });

  const rows =
    everyGroup === 0 && !searchesAll
      ? []
      : yield* findProducts({
          text,
          groups: reading.groups,
          amounts: reading.amounts,
          since,
          limit,
        });

  const others = rows.filter((product) => product.id !== productId);
  const [best] = others;
  const needed = Math.max(1, coreCount - 1);

  const isAnswer =
    best !== undefined &&
    (coreCount === 0 ? best.allMatched === everyGroup : best.coreMatched >= needed);

  return {
    reading,
    products: [
      ...named,
      ...(isAnswer
        ? others.filter(
            (product) =>
              product.coreMatched === best.coreMatched && product.allMatched === best.allMatched,
          )
        : []),
    ].map(Struct.omit(["coreMatched", "allMatched"])),
  };
});

export const findStoreProducts = Effect.fn("findStoreProducts")(function* findStoreProducts(
  query: string,
  limit?: number,
) {
  const terms = yield* liveSearchTerms(firstSearchLetters(query));

  return yield* searchWithIndex(indexSearchTerms(terms), query, limit);
});
