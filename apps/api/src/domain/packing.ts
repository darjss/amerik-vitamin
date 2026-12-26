import {
  InvalidPackingQuantity,
  ReadyToPack,
  type OrderId,
  type SetPackingTick,
  type FlagPackingShortage,
} from "@amerik/contracts";
import { Database, dieOnDatabaseError, notify, schema, transaction } from "@amerik/db";
import { and, asc, eq, inArray, isNull, sum, getTableColumns } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { toShip } from "./inbox";
import { deliveryZoneOf } from "./delivery-zone";
import { deductOrderStockOnce, lockOrder, requireShippable, setStatus } from "./orders";
import { loadStoreConfig } from "./store";

const { orderLines, orders, products, packingTicks, legacyOrderLines, customers, payments } =
  schema;

export const listPackingQueue = Effect.fn("packing.listQueue")(function* listPackingQueue() {
  const db = yield* Database;
  const config = yield* loadStoreConfig();

  const queueOrders = yield* db
    .select({
      ...getTableColumns(orders),
      customerPhone: customers.phone,
      paid: sum(payments.amount).mapWith(Number),
    })
    .from(orders)
    .leftJoin(customers, eq(orders.customerId, customers.id))
    .leftJoin(payments, eq(payments.orderId, orders.id))
    .where(toShip)
    .groupBy(orders.id, customers.id)
    .orderBy(asc(orders.createdAt), asc(orders.id));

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

  const tickByKey = new Map<string, (typeof tickRows)[number]>(
    tickRows.map((tick) => [`${tick.orderId}:${tick.productId}`, tick]),
  );

  const linesByOrder = Map.groupBy(
    lineRows.map((line) => ({
      ...line,
      tick: tickByKey.get(`${line.orderId}:${line.productId}`) ?? null,
    })),
    (line) => line.orderId,
  );

  const unresolved = yield* db
    .select()
    .from(legacyOrderLines)
    .where(and(inArray(legacyOrderLines.orderId, orderIds), isNull(legacyOrderLines.productId)))
    .orderBy(legacyOrderLines.legacySlug);

  const unresolvedByOrder = Map.groupBy(unresolved, (row) => row.orderId);

  return {
    config,
    orders: queueOrders.map(({ paid, ...order }) => ({
      ...order,
      deliveryZone: order.fulfillment === "courier" ? deliveryZoneOf(order) : null,
      balance: order.total - (paid ?? 0),
      lines: linesByOrder.get(order.id) ?? [],
      unresolvedLegacyLines: unresolvedByOrder.get(order.id) ?? [],
    })),
  };
}, dieOnDatabaseError);

export const markOrderReadyToPack = Effect.fn("packing.markReadyToPack")(
  function* markOrderReadyToPack(orderId: OrderId, actor: string) {
    const order = yield* lockOrder(orderId);
    const idempotent = order.status === "ready_to_pack";
    yield* requireShippable(order);
    const stockDeducted = yield* deductOrderStockOnce(order, actor);
    yield* setStatus(orderId, "ready_to_pack", actor).pipe(
      Effect.when(Effect.succeed(!idempotent)),
    );

    return ReadyToPack.make({ orderId, status: "ready_to_pack", stockDeducted, idempotent });
  },
  transaction,
);

export const setPackingTick = Effect.fn("packing.setTick")(function* setPackingTick(
  input: SetPackingTick,
  actor: string,
) {
  yield* lockOrder(input.orderId);
  yield* Effect.fail(new InvalidPackingQuantity({ ...input, quantity: input.pickedQty })).pipe(
    Effect.when(Effect.succeed(!Number.isInteger(input.pickedQty) || input.pickedQty < 0)),
  );
  const db = yield* Database;
  const now = DateTime.toDateUtc(yield* DateTime.now);

  const picked = { pickedQty: input.pickedQty, bagged: input.bagged, actor, updatedAt: now };

  const [row] = yield* db
    .insert(packingTicks)
    .values({ orderId: input.orderId, productId: input.productId, ...picked })
    .onConflictDoUpdate({
      target: [packingTicks.orderId, packingTicks.productId],
      set: picked,
    })
    .returning();

  return row;
}, transaction);

export const flagPackingShortage = Effect.fn("packing.flagShortage")(function* flagPackingShortage(
  input: FlagPackingShortage,
  actor: string,
) {
  const db = yield* Database;
  const now = DateTime.toDateUtc(yield* DateTime.now);
  const order = yield* lockOrder(input.orderId);
  yield* Effect.fail(new InvalidPackingQuantity({ ...input, quantity: input.shortageQty })).pipe(
    Effect.when(Effect.succeed(!Number.isInteger(input.shortageQty) || input.shortageQty <= 0)),
  );

  const [product] = yield* db
    .select({ name: products.name })
    .from(products)
    .where(eq(products.id, input.productId));

  const shortage = {
    shortageFlaggedAt: now,
    shortageQty: input.shortageQty,
    actor,
    updatedAt: now,
  };

  const [tick] = yield* db
    .insert(packingTicks)
    .values({
      orderId: input.orderId,
      productId: input.productId,
      pickedQty: 0,
      bagged: false,
      ...shortage,
    })
    .onConflictDoUpdate({
      target: [packingTicks.orderId, packingTicks.productId],
      set: shortage,
    })
    .returning();

  const label = product?.name ?? input.productId;

  yield* notify(
    "packing_shortage",
    `Тавиур дээр алга: #${order.number} ${label} (${input.shortageQty} ш дутуу)`,
    {
      idempotencyKey: `packing_shortage:${input.orderId}:${input.productId}`,
      payload: { ...input, orderNumber: order.number },
    },
  );

  return tick;
}, transaction);
