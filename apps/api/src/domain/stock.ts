import { ProductUnavailable } from "@amerik/contracts";
import type {
  AdjustStock,
  CountStock,
  OrderId,
  OrderStatus,
  PaymentTerms,
  ProductId,
  ReceiveStock,
} from "@amerik/contracts";
import {
  Database,
  dieOnDatabaseError,
  moveStock,
  schema,
  soldOnShelf,
  transaction,
} from "@amerik/db";
import { eq, gte } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { wakeRestockWaitlist } from "./store";

const { packingTicks, products, stockMoves } = schema;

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

export const recheckBag = Effect.fn("recheckBag")(function* recheckBag<
  Order extends {
    readonly id: OrderId;
    readonly status: OrderStatus;
    readonly terms: PaymentTerms;
  },
>(
  order: Order,
  was: ReadonlyMap<ProductId, number>,
  will: ReadonlyMap<ProductId, number>,
  actor: string,
) {
  const db = yield* Database;
  const updatedAt = DateTime.toDateUtc(yield* DateTime.now);
  const bagged = order.status === "ready_to_pack";

  const ticks = yield* db
    .delete(packingTicks)
    .where(eq(packingTicks.orderId, order.id))
    .returning();

  const tickOf = new Map(ticks.map((tick) => [tick.productId, tick]));

  yield* db.insert(packingTicks).values(
    [...will].map(([productId, quantity]) => {
      const tick = tickOf.get(productId);
      const offShelf = bagged ? was.get(productId) : tick?.pickedQty;

      return {
        orderId: order.id,
        productId,
        pickedQty: Math.min(offShelf ?? 0, quantity),
        bagged: false,
        shortageFlaggedAt: bagged ? null : tick?.shortageFlaggedAt,
        shortageQty: bagged ? null : tick?.shortageQty,
        actor,
        updatedAt,
      };
    }),
  );

  const queued: OrderStatus = order.terms === "cod" ? "new" : "paid";

  return bagged ? { ...order, status: queued } : order;
});

export const countStock = Effect.fn("countStock")(function* countStock(
  input: CountStock,
  actor: string,
) {
  const previous = yield* lockStock(input.productId);
  const stock = previous ?? 0;

  const change = input.counted - (yield* soldUnitsOnShelf(input.productId)) - stock;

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

export const adjustStock = Effect.fn("adjustStock")(function* adjustStock(
  input: AdjustStock,
  actor: string,
) {
  const previous = yield* lockStock(input.productId);
  const stock = previous ?? 0;
  const change = Math.max(input.change, -Math.max(stock, 0));

  yield* moveStock({ productId: input.productId, change, reason: "count", actor });
  yield* wakeRestockWaitlist(input.productId, previous, stock + change);

  return { stock: stock + change };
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
