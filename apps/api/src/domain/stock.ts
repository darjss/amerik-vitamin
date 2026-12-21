import { ProductUnavailable } from "@amerik/contracts";
import type { CountStock, ReceiveStock } from "@amerik/contracts";
import { Database, moveStock, schema, transaction } from "@amerik/db";
import { eq } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { wakeRestockWaitlist } from "./store";

const { products } = schema;

export const countStock = Effect.fn("countStock")(function* countStock(
  input: CountStock,
  actor: string,
) {
  const db = yield* Database;

  const [selectedProduct] = yield* db
    .select({ stock: products.stock })
    .from(products)
    .where(eq(products.id, input.productId))
    .for("update");

  const product = yield* selectedProduct === undefined
    ? Effect.fail(new ProductUnavailable({ productId: input.productId }))
    : Effect.succeed(selectedProduct);

  const change = input.counted - (product.stock ?? 0);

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
  const db = yield* Database;

  const [selectedProduct] = yield* db
    .select({ id: products.id, stock: products.stock })
    .from(products)
    .where(eq(products.id, input.productId))
    .for("update");

  const product = yield* selectedProduct === undefined
    ? Effect.fail(new ProductUnavailable({ productId: input.productId }))
    : Effect.succeed(selectedProduct);

  const moved = yield* moveStock({
    productId: input.productId,
    change: input.received,
    reason: "receipt",
    note: input.note,
    actor,
  });

  const nextStock = moved.stock ?? input.received;
  yield* wakeRestockWaitlist(input.productId, product.stock, nextStock);

  return { stock: nextStock };
}, transaction);
