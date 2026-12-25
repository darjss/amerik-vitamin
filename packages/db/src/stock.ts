import { newId, StockMoveId } from "@amerik/contracts";
import type { OrderId, ProductId, StockMoveReason } from "@amerik/contracts";
import { eq, sql } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { Database } from "./database.ts";
import { notify } from "./outbox.ts";
import { products, stockMoves } from "./schema.ts";

const STARTS_STOCK = new Set<StockMoveReason>(["count", "receipt"]);

export const moveStock = Effect.fn("moveStock")(function* moveStock(move: {
  readonly productId: ProductId;
  readonly change: number;
  readonly reason: StockMoveReason;
  readonly orderId?: OrderId;
  readonly note?: string;
  readonly actor: string;
}) {
  const db = yield* Database;

  const stock = STARTS_STOCK.has(move.reason)
    ? sql`coalesce(${products.stock}, 0) + ${move.change}`
    : sql`${products.stock} + ${move.change}`;

  const [selectedProduct] = yield* db
    .update(products)
    .set({ stock })
    .where(eq(products.id, move.productId))
    .returning({ stock: products.stock, cost: products.cost, name: products.name });

  const product = yield* selectedProduct === undefined
    ? Effect.die(`moveStock: no product ${move.productId}`)
    : Effect.succeed(selectedProduct);

  yield* product.stock !== null && product.stock < 0 && product.stock - move.change >= 0
    ? notify(
        "oversold",
        `Үлдэгдэл хасах руу орлоо: ${product.name}, ${product.stock} ширхэг. Илүү зарсан эсвэл тоо буруу, тоолж шалгана уу.`,
      )
    : Effect.void;

  yield* db.insert(stockMoves).values({
    ...move,
    id: yield* newId(StockMoveId),
    createdAt: DateTime.toDateUtc(yield* DateTime.now),
  });

  return product;
});
