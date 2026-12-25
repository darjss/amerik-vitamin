import type { ProductId } from "@amerik/contracts";
import { Database, soldSince } from "@amerik/db";
import { inArray } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

export const sold30Since = Effect.fn("sold30Since")(function* sold30Since() {
  return DateTime.toDateUtc(DateTime.subtract(yield* DateTime.now, { days: 30 }));
});

export const soldUnits = (stockChange: number | null) => Math.max(0, -(stockChange ?? 0));

export const sold30ByProduct = Effect.fn("sold30ByProduct")(function* sold30ByProduct(
  productIds: ReadonlyArray<ProductId>,
) {
  const db = yield* Database;
  const sold = soldSince(db, yield* sold30Since());

  const rows = yield* db
    .select({ productId: sold.productId, change: sold.change })
    .from(sold)
    .where(inArray(sold.productId, productIds));

  return new Map(rows.map((row) => [row.productId, soldUnits(row.change)]));
});
