import { ProductUnavailable } from "@amerik/contracts";
import type { CountStock, ProductId, ReceiveStock } from "@amerik/contracts";
import { Database, dieOnDatabaseError, moveStock, schema, transaction } from "@amerik/db";
import { eq, gte } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { wakeRestockWaitlist } from "./store";

const { products, stockMoves } = schema;

const RECENT_MINUTES = 10;

export const stockMovedRecently = Effect.fn("stockMovedRecently")(function* stockMovedRecently() {
  const db = yield* Database;
  const since = DateTime.subtract(yield* DateTime.now, { minutes: RECENT_MINUTES });

  const moves = yield* db
    .select({ id: stockMoves.id })
    .from(stockMoves)
    .where(gte(stockMoves.createdAt, DateTime.toDateUtc(since)))
    .limit(1);

  return moves.length > 0;
}, dieOnDatabaseError);

const lockStock = Effect.fn("lockStock")(function* lockStock(productId: ProductId) {
  const db = yield* Database;

  const [product] = yield* db
    .select({ stock: products.stock })
    .from(products)
    .where(eq(products.id, productId))
    .for("update");

  return yield* product === undefined
    ? Effect.fail(new ProductUnavailable({ productId }))
    : Effect.succeed(product.stock);
});

export const countStock = Effect.fn("countStock")(function* countStock(
  input: CountStock,
  actor: string,
) {
  const stock = yield* lockStock(input.productId);
  const change = input.counted - (stock ?? 0);

  yield* moveStock({
    productId: input.productId,
    change,
    reason: "count",
    note: input.note,
    actor,
  });

  return { stock: input.counted, change };
}, transaction);

export const receiveStock = Effect.fn("receiveStock")(function* receiveStock(
  input: ReceiveStock,
  actor: string,
) {
  const stock = yield* lockStock(input.productId);

  const moved = yield* moveStock({
    productId: input.productId,
    change: input.received,
    reason: "receipt",
    note: input.note,
    actor,
  });

  const nextStock = moved.stock ?? input.received;
  yield* wakeRestockWaitlist(input.productId, stock, nextStock);

  return { stock: nextStock };
}, transaction);
