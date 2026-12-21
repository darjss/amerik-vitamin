import type { ProductId } from "@amerik/contracts";
import { Database, schema } from "@amerik/db";
import { and, eq, gte, inArray, sum } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

const { stockMoves } = schema;

export const sold30Since = Effect.fn("sold30Since")(function* sold30Since() {
  return DateTime.toDateUtc(DateTime.subtract(yield* DateTime.now, { days: 30 }));
});

export const sold30Subquery = (db: typeof Database.Service, since: Date) =>
  db
    .select({
      productId: stockMoves.productId,
      change: sum(stockMoves.change).mapWith(Number).as("sold_change"),
    })
    .from(stockMoves)
    .where(and(eq(stockMoves.reason, "sale"), gte(stockMoves.createdAt, since)))
    .groupBy(stockMoves.productId)
    .as("sold30");

export const sold30ByProduct = Effect.fn("sold30ByProduct")(function* sold30ByProduct(
  productIds?: ReadonlyArray<ProductId>,
) {
  const db = yield* Database;
  const since = yield* sold30Since();

  const rows =
    productIds !== undefined && productIds.length === 0
      ? []
      : yield* db
          .select({
            productId: stockMoves.productId,
            change: sum(stockMoves.change).mapWith(Number),
          })
          .from(stockMoves)
          .where(
            and(
              eq(stockMoves.reason, "sale"),
              gte(stockMoves.createdAt, since),
              productIds === undefined ? undefined : inArray(stockMoves.productId, productIds),
            ),
          )
          .groupBy(stockMoves.productId);

  return new Map<ProductId, number>(
    rows.map((row) => [row.productId, Math.max(0, -(row.change ?? 0))]),
  );
});
