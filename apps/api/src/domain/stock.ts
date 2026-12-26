import { ProductUnavailable } from "@amerik/contracts";
import type { AdjustStock, CountStock, ProductId, ReceiveStock } from "@amerik/contracts";
import { Database, moveStock, schema, transaction } from "@amerik/db";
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

export const adjustStock = Effect.fn("adjustStock")(function* adjustStock(
  input: AdjustStock,
  actor: string,
) {
  yield* lockStock(input.productId);

  const moved = yield* moveStock({
    productId: input.productId,
    change: input.change,
    reason: "count",
    actor,
  });

  return { stock: moved.stock ?? input.change };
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
