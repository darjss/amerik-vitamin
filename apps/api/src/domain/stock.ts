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
import { Database, moveStock, schema, transaction } from "@amerik/db";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { wakeRestockWaitlist } from "./store";

const { orderLines, orders, packingTicks, products } = schema;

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

const soldUnitsOnShelf = Effect.fn("soldUnitsOnShelf")(function* soldUnitsOnShelf(
  productId: ProductId,
) {
  const db = yield* Database;

  const lines = yield* db
    .select({
      quantity: orderLines.quantity,
      picked: packingTicks.pickedQty,
      bagged: packingTicks.bagged,
    })
    .from(orderLines)
    .innerJoin(orders, eq(orders.id, orderLines.orderId))
    .leftJoin(
      packingTicks,
      and(
        eq(packingTicks.orderId, orderLines.orderId),
        eq(packingTicks.productId, orderLines.productId),
      ),
    )
    .where(
      and(
        eq(orderLines.productId, productId),
        inArray(orders.status, ["new", "paid"]),
        isNotNull(orders.stockDeductedAt),
      ),
    );

  return lines.reduce(
    (units, { quantity, picked, bagged }) =>
      units + (bagged === true ? 0 : Math.max(0, quantity - (picked ?? 0))),
    0,
  );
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
