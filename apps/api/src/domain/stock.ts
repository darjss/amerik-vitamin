import { ProductUnavailable } from "@amerik/contracts";
import type { CountStock, ProductId, ReceiveStock } from "@amerik/contracts";
import { Database, moveStock, schema, soldOnShelf, transaction } from "@amerik/db";
import { eq } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { wakeRestockWaitlist } from "./store";

const { products } = schema;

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

export const soldUnitsOnShelf = Effect.fn("soldUnitsOnShelf")(function* soldUnitsOnShelf(
  productId: ProductId,
) {
  const db = yield* Database;
  const shelf = soldOnShelf(db);

  const [sold] = yield* db
    .select({ units: shelf.units })
    .from(shelf)
    .where(eq(shelf.productId, productId));

  return sold?.units ?? 0;
});

export const countStock = Effect.fn("countStock")(function* countStock(
  input: CountStock,
  actor: string,
) {
  const previous = yield* lockStock(input.productId);
  const stock = previous ?? 0;

  const change =
    "counted" in input
      ? input.counted - (yield* soldUnitsOnShelf(input.productId)) - stock
      : Math.max(input.change, -Math.max(stock, 0));

  yield* moveStock({
    productId: input.productId,
    change,
    reason: "count",
    note: input.note,
    actor,
  });

  yield* wakeRestockWaitlist(input.productId, previous, stock + change);

  return { stock: stock + change, change };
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
