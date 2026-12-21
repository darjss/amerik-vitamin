import {
  newId,
  OrderId,
  OrderNotFound,
  OutboxId,
  ProductId,
  WrongOrderStatus,
} from "@amerik/contracts";
import { Database, moveStock, schema, schemaV22, transaction } from "@amerik/db";
import { and, asc, eq, inArray, or } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

const { orderLines, orders, outbox, products, storeConfig } = schema;

const { packingTicks } = schemaV22;

export class InvalidPackingQuantity extends Schema.TaggedError<
  InvalidPackingQuantity,
  { readonly brand: unique symbol }
>()("InvalidPackingQuantity", {
  orderId: OrderId,
  productId: ProductId,
  quantity: Schema.Int,
}) {}

/**
 * Cross-midnight `to_ship` packing queue (Scar #4: NEVER filter by "today only").
 * Returns all open orders needing packing ordered oldest-first, joined with lines,
 * product details, persisted Postgres `packing_ticks`, and `store_config`.
 */
export const listPackingQueue = Effect.fn("packing.listQueue")(function* listPackingQueue() {
  const db = yield* Database;

  const [configRow] = yield* db
    .select({
      deliveryFee: storeConfig.deliveryFee,
      cutoffHourUb: storeConfig.cutoffHourUb,
      cutoffMinuteUb: storeConfig.cutoffMinuteUb,
    })
    .from(storeConfig)
    .where(eq(storeConfig.id, 1));

  const queueOrders = yield* db
    .select()
    .from(orders)
    .where(
      or(
        inArray(orders.status, ["paid", "ready_to_pack"]),
        and(eq(orders.status, "new"), eq(orders.terms, "cod")),
      ),
    )
    .orderBy(asc(orders.createdAt), asc(orders.id));

  if (queueOrders.length === 0) {
    return {
      config: configRow ?? null,
      orders: [],
    };
  }

  const orderIds = queueOrders.map((order) => order.id);

  const lineRows = yield* db
    .select({
      orderId: orderLines.orderId,
      productId: orderLines.productId,
      quantity: orderLines.quantity,
      unitPrice: orderLines.unitPrice,
      name: products.name,
      nameMn: products.nameMn,
      count: products.count,
      images: products.images,
      stock: products.stock,
    })
    .from(orderLines)
    .innerJoin(products, eq(orderLines.productId, products.id))
    .where(inArray(orderLines.orderId, orderIds))
    .orderBy(asc(orderLines.productId));

  const tickRows = yield* db
    .select()
    .from(packingTicks)
    .where(inArray(packingTicks.orderId, orderIds));

  const tickByKey = new Map(
    tickRows.map((tick) => [`${tick.orderId}:${tick.productId}`, tick] as const),
  );

  const linesByOrder = new Map<
    OrderId,
    Array<(typeof lineRows)[number] & { readonly tick: (typeof tickRows)[number] | null }>
  >();

  for (const line of lineRows) {
    const existing = linesByOrder.get(line.orderId) ?? [];
    const tick = tickByKey.get(`${line.orderId}:${line.productId}`) ?? null;

    existing.push({ ...line, tick });
    linesByOrder.set(line.orderId, existing);
  }

  return {
    config: configRow ?? null,
    orders: queueOrders.map((order) => ({
      ...order,
      lines: linesByOrder.get(order.id) ?? [],
    })),
  };
});

/**
 * Transitions a `new` COD order to `ready_to_pack` (`Савлах`) and deducts stock
 * once in `productId` order (Decision #1: COD deducts on `ready_to_pack`, NOT `shipped`).
 * Calling it on an order that already has `stockDeductedAt` set never double-deducts.
 */
export const markOrderReadyToPack = Effect.fn("packing.markReadyToPack")(
  function* markOrderReadyToPack(orderId: OrderId, actor: string) {
    const db = yield* Database;
    const now = DateTime.toDateUtc(yield* DateTime.now);

    const [order] = yield* db.select().from(orders).where(eq(orders.id, orderId)).for("update");

    if (order === undefined) return yield* new OrderNotFound({ orderId });

    if (order.status === "ready_to_pack") {
      return {
        orderId: order.id,
        status: "ready_to_pack" as const,
        stockDeducted: false,
        idempotent: true,
      };
    }

    const allowed = order.status === "paid" || (order.status === "new" && order.terms === "cod");

    if (!allowed) {
      return yield* new WrongOrderStatus({ orderId: order.id, status: order.status });
    }

    let stockDeducted = false;

    if (order.stockDeductedAt === null) {
      const lines = yield* db
        .select()
        .from(orderLines)
        .where(eq(orderLines.orderId, order.id))
        .orderBy(orderLines.productId);

      yield* Effect.forEach(
        lines,
        (line) =>
          moveStock({
            productId: line.productId,
            change: -line.quantity,
            reason: "sale",
            orderId: order.id,
            actor,
          }).pipe(
            Effect.flatMap((product) =>
              db
                .update(orderLines)
                .set({ unitCost: product.cost })
                .where(
                  and(eq(orderLines.orderId, order.id), eq(orderLines.productId, line.productId)),
                ),
            ),
          ),
        { discard: true },
      );

      stockDeducted = true;
    }

    yield* db
      .update(orders)
      .set({
        status: "ready_to_pack",
        stockDeductedAt: order.stockDeductedAt ?? now,
      })
      .where(eq(orders.id, order.id));

    return {
      orderId: order.id,
      status: "ready_to_pack" as const,
      stockDeducted,
      idempotent: false,
    };
  },
  transaction,
);

/**
 * Upserts packing pick/bag progress into Postgres `shop.packing_ticks`
 * (Scar #4: never in `localStorage`).
 */
export const setPackingTick = Effect.fn("packing.setTick")(function* setPackingTick(
  input: {
    readonly orderId: OrderId;
    readonly productId: ProductId;
    readonly pickedQty: number;
    readonly bagged: boolean;
  },
  actor: string,
) {
  if (!Number.isInteger(input.pickedQty) || input.pickedQty < 0) {
    return yield* new InvalidPackingQuantity({
      orderId: input.orderId,
      productId: input.productId,
      quantity: input.pickedQty,
    });
  }

  const db = yield* Database;
  const now = DateTime.toDateUtc(yield* DateTime.now);

  const [row] = yield* db
    .insert(packingTicks)
    .values({
      orderId: input.orderId,
      productId: input.productId,
      pickedQty: input.pickedQty,
      bagged: input.bagged,
      actor,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [packingTicks.orderId, packingTicks.productId],
      set: {
        pickedQty: input.pickedQty,
        bagged: input.bagged,
        actor,
        updatedAt: now,
      },
    })
    .returning();

  return row;
}, transaction);

/**
 * 2-tap `Тавиур дээр алга` shortage flag: persists the shortage on `shop.packing_ticks`
 * and writes a `packing_shortage` row into `shop.outbox` in the same transaction.
 */
export const flagPackingShortage = Effect.fn("packing.flagShortage")(function* flagPackingShortage(
  input: {
    readonly orderId: OrderId;
    readonly productId: ProductId;
    readonly shortageQty: number;
  },
  actor: string,
) {
  if (!Number.isInteger(input.shortageQty) || input.shortageQty <= 0) {
    return yield* new InvalidPackingQuantity({
      orderId: input.orderId,
      productId: input.productId,
      quantity: input.shortageQty,
    });
  }

  const db = yield* Database;
  const now = DateTime.toDateUtc(yield* DateTime.now);

  const [order] = yield* db
    .select({ id: orders.id, number: orders.number })
    .from(orders)
    .where(eq(orders.id, input.orderId));

  if (order === undefined) return yield* new OrderNotFound({ orderId: input.orderId });

  const [product] = yield* db
    .select({ name: products.name })
    .from(products)
    .where(eq(products.id, input.productId));

  const [tick] = yield* db
    .insert(packingTicks)
    .values({
      orderId: input.orderId,
      productId: input.productId,
      pickedQty: 0,
      bagged: false,
      shortageFlaggedAt: now,
      shortageQty: input.shortageQty,
      actor,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [packingTicks.orderId, packingTicks.productId],
      set: {
        shortageFlaggedAt: now,
        shortageQty: input.shortageQty,
        actor,
        updatedAt: now,
      },
    })
    .returning();

  const label = product?.name ?? input.productId;

  yield* db
    .insert(outbox)
    .values({
      id: yield* newId(OutboxId),
      kind: "packing_shortage",
      text: `Тавиур дээр алга: #${order.number} ${label} (${input.shortageQty} ш дутуу)`,
      idempotencyKey: `packing_shortage:${input.orderId}:${input.productId}`,
      payload: {
        orderId: input.orderId,
        orderNumber: order.number,
        productId: input.productId,
        shortageQty: input.shortageQty,
      },
      createdAt: now,
    })
    .onConflictDoNothing({ target: outbox.idempotencyKey });

  return tick;
}, transaction);
