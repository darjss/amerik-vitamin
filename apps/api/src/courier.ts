import {
  DeliveryDispatchId,
  newId,
  OrderEventId,
  OrderId,
  OrderNotFound,
  OutboxId,
  PaymentConflict,
  PaymentId,
  WrongOrderStatus,
} from "@amerik/contracts";
import { Database, moveStock, schema, schemaV22, transaction } from "@amerik/db";
import { and, desc, eq, inArray, sum } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

const { customers, orderEvents, orderLines, orders, outbox, payments } = schema;

const { deliveryDispatches } = schemaV22;

export class InvalidCourierCashAmount extends Schema.TaggedError<
  InvalidCourierCashAmount,
  { readonly brand: unique symbol }
>()("InvalidCourierCashAmount", {
  orderId: OrderId,
  amount: Schema.Int,
}) {}

const toHex = (bytes: ArrayBuffer | Uint8Array): string =>
  [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

const computeCourierFingerprint = (orderId: OrderId, address: string, phone: string) =>
  Effect.promise(async () => {
    const encoded = new TextEncoder().encode(
      `${orderId}|${address.trim()}|${phone.trim()}|local_courier`,
    );

    const digest = await crypto.subtle.digest("SHA-256", encoded);

    return toHex(digest);
  });

const paidSum = Effect.fn("courier.paidSum")(function* paidSum(orderId: OrderId) {
  const db = yield* Database;

  const [row] = yield* db
    .select({ paid: sum(payments.amount).mapWith(Number) })
    .from(payments)
    .where(eq(payments.orderId, orderId));

  return row?.paid ?? 0;
});

const deductLinesOnce = Effect.fn("courier.deductLinesOnce")(function* deductLinesOnce(
  orderId: OrderId,
  actor: string,
  now: Date,
) {
  const db = yield* Database;

  const lines = yield* db
    .select()
    .from(orderLines)
    .where(eq(orderLines.orderId, orderId))
    .orderBy(orderLines.productId);

  yield* Effect.forEach(
    lines,
    (line) =>
      moveStock({
        productId: line.productId,
        change: -line.quantity,
        reason: "sale",
        orderId,
        actor,
      }).pipe(
        Effect.flatMap((product) =>
          db
            .update(orderLines)
            .set({ unitCost: product.cost })
            .where(and(eq(orderLines.orderId, orderId), eq(orderLines.productId, line.productId))),
        ),
      ),
    { discard: true },
  );

  yield* db.update(orders).set({ stockDeductedAt: now }).where(eq(orders.id, orderId));
});

/**
 * Hands off Messenger/manual COD (or local delivery) orders to the local `/courier`
 * workflow (Decision #6: COD NEVER goes to TU Delivery).
 * Deducts stock once only if `stockDeductedAt` is still null.
 */
export const handoffToCourier = Effect.fn("courier.handoff")(function* handoffToCourier(
  orderIds: ReadonlyArray<OrderId>,
  actor: string,
) {
  if (orderIds.length === 0) return [];

  const db = yield* Database;
  const now = DateTime.toDateUtc(yield* DateTime.now);
  const sortedIds = [...new Set(orderIds)].toSorted();

  const lockedOrders = yield* db
    .select()
    .from(orders)
    .where(inArray(orders.id, sortedIds))
    .orderBy(orders.id)
    .for("update");

  const byId = new Map(lockedOrders.map((row) => [row.id, row] as const));

  for (const id of sortedIds) {
    if (!byId.has(id)) return yield* new OrderNotFound({ orderId: id });
  }

  const results: Array<{
    readonly orderId: OrderId;
    readonly dispatchId: DeliveryDispatchId;
    readonly getMoney: number;
    readonly idempotent: boolean;
  }> = [];

  for (const orderId of sortedIds) {
    const order = byId.get(orderId);

    if (order === undefined) return yield* new OrderNotFound({ orderId });

    const customerPhone =
      order.customerId === null
        ? ""
        : ((yield* db
            .select({ phone: customers.phone })
            .from(customers)
            .where(eq(customers.id, order.customerId)))[0]?.phone ?? "");

    const address = order.address ?? "";
    const fingerprint = yield* computeCourierFingerprint(order.id, address, customerPhone);

    const [existing] = yield* db
      .select()
      .from(deliveryDispatches)
      .where(
        and(
          eq(deliveryDispatches.orderId, order.id),
          eq(deliveryDispatches.fingerprint, fingerprint),
        ),
      );

    if (existing !== undefined) {
      results.push({
        orderId: order.id,
        dispatchId: existing.id,
        getMoney: existing.getMoney,
        idempotent: true,
      });
      continue;
    }

    const allowed =
      order.status === "ready_to_pack" ||
      order.status === "paid" ||
      (order.status === "new" && order.terms === "cod");

    if (!allowed) {
      return yield* new WrongOrderStatus({ orderId: order.id, status: order.status });
    }

    if (order.stockDeductedAt === null) {
      yield* deductLinesOnce(order.id, actor, now);
    }

    const balance = order.total - (yield* paidSum(order.id));
    const getMoney = Math.max(0, balance);
    const dispatchId = yield* newId(DeliveryDispatchId);

    const [inserted] = yield* db
      .insert(deliveryDispatches)
      .values({
        id: dispatchId,
        orderId: order.id,
        provider: "local_courier",
        fingerprint,
        zone: order.deliveryZone,
        getMoney,
        status: "dispatched",
        payload: {
          orderNumber: order.number,
          address,
          phone: customerPhone,
          getMoney,
          note: order.notes ?? undefined,
        },
        createdAt: now,
        dispatchedAt: now,
      })
      .onConflictDoNothing({
        target: [deliveryDispatches.orderId, deliveryDispatches.fingerprint],
      })
      .returning({ id: deliveryDispatches.id });

    if (inserted === undefined) {
      const [raced] = yield* db
        .select()
        .from(deliveryDispatches)
        .where(
          and(
            eq(deliveryDispatches.orderId, order.id),
            eq(deliveryDispatches.fingerprint, fingerprint),
          ),
        );

      results.push({
        orderId: order.id,
        dispatchId: raced?.id ?? dispatchId,
        getMoney: raced?.getMoney ?? getMoney,
        idempotent: true,
      });
      continue;
    }

    yield* db.update(orders).set({ status: "shipped" }).where(eq(orders.id, order.id));
    yield* db.insert(orderEvents).values({
      id: yield* newId(OrderEventId),
      orderId: order.id,
      type: "shipped",
      actor,
      createdAt: now,
    });

    yield* db
      .insert(outbox)
      .values({
        id: yield* newId(OutboxId),
        kind: "order_dispatched",
        text: `Курьерт өглөө #${order.number} (авах мөнгө: ${getMoney.toLocaleString("en-US")}₮)`,
        idempotencyKey: `order_dispatched:${order.id}:${fingerprint}`,
        payload: {
          orderId: order.id,
          orderNumber: order.number,
          provider: "local_courier",
          getMoney,
        },
        createdAt: now,
      })
      .onConflictDoNothing({ target: outbox.idempotencyKey });

    results.push({
      orderId: order.id,
      dispatchId: inserted.id,
      getMoney,
      idempotent: false,
    });
  }

  return results;
}, transaction);

/**
 * Records cash collected by the local courier (`Бэлэн мөнгө авсан`).
 * When total paid covers `order.total`, marks the local courier dispatch and order
 * `delivered` and writes both `order_paid` and `capi_purchase` to `shop.outbox`
 * inside the same Postgres transaction (Scar #11).
 */
export const collectCourierCash = Effect.fn("courier.collectCash")(function* collectCourierCash(
  input: {
    readonly orderId: OrderId;
    readonly amount: number;
    readonly providerRef?: string;
  },
  actor: string,
) {
  if (!Number.isInteger(input.amount) || input.amount <= 0) {
    return yield* new InvalidCourierCashAmount({
      orderId: input.orderId,
      amount: input.amount,
    });
  }

  const db = yield* Database;
  const now = DateTime.toDateUtc(yield* DateTime.now);

  const [order] = yield* db.select().from(orders).where(eq(orders.id, input.orderId)).for("update");

  if (order === undefined) return yield* new OrderNotFound({ orderId: input.orderId });

  if (input.providerRef !== undefined) {
    const [existingPayment] = yield* db
      .select()
      .from(payments)
      .where(eq(payments.providerRef, input.providerRef));

    if (existingPayment !== undefined) {
      if (existingPayment.orderId !== order.id || existingPayment.amount !== input.amount) {
        return yield* new PaymentConflict({ providerRef: input.providerRef });
      }

      const paid = yield* paidSum(order.id);

      return {
        paymentId: existingPayment.id,
        status: order.status,
        paid,
        balance: order.total - paid,
        idempotent: true,
      };
    }
  }

  if (order.status !== "shipped") {
    return yield* new WrongOrderStatus({ orderId: order.id, status: order.status });
  }

  const paymentId = yield* newId(PaymentId);

  yield* db.insert(payments).values({
    id: paymentId,
    orderId: order.id,
    amount: input.amount,
    method: "cash",
    providerRef: input.providerRef,
    actor,
    createdAt: now,
  });

  yield* db.insert(orderEvents).values({
    id: yield* newId(OrderEventId),
    orderId: order.id,
    type: "payment_recorded",
    actor,
    data: {
      paymentId,
      amount: input.amount,
      method: "cash",
    },
    createdAt: now,
  });

  const paid = yield* paidSum(order.id);
  const settled = paid >= order.total;
  let nextStatus: "shipped" | "delivered" = order.status;

  if (settled) {
    const [dispatch] = yield* db
      .select()
      .from(deliveryDispatches)
      .where(
        and(
          eq(deliveryDispatches.orderId, order.id),
          eq(deliveryDispatches.provider, "local_courier"),
        ),
      )
      .orderBy(desc(deliveryDispatches.createdAt))
      .limit(1)
      .for("update");

    if (dispatch !== undefined && dispatch.status !== "delivered") {
      yield* db
        .update(deliveryDispatches)
        .set({
          status: "delivered",
          deliveredAt: dispatch.deliveredAt ?? now,
        })
        .where(eq(deliveryDispatches.id, dispatch.id));
    }

    yield* db.update(orders).set({ status: "delivered" }).where(eq(orders.id, order.id));
    yield* db.insert(orderEvents).values({
      id: yield* newId(OrderEventId),
      orderId: order.id,
      type: "delivered",
      actor,
      createdAt: now,
    });

    nextStatus = "delivered";

    yield* db
      .insert(outbox)
      .values({
        id: yield* newId(OutboxId),
        kind: "order_paid",
        text: `Бэлэн мөнгө авлаа #${order.number}: ${paid.toLocaleString("en-US")}₮`,
        idempotencyKey: `order_paid:${order.id}`,
        payload: {
          orderId: order.id,
          orderNumber: order.number,
          paid,
          method: "cash",
        },
        createdAt: now,
      })
      .onConflictDoNothing({ target: outbox.idempotencyKey });

    yield* db
      .insert(outbox)
      .values({
        id: yield* newId(OutboxId),
        kind: "capi_purchase",
        text: `CAPI Purchase #${order.number}: ${order.total.toLocaleString("en-US")}₮`,
        idempotencyKey: `capi_purchase:${order.id}`,
        payload: {
          orderId: order.id,
          orderNumber: order.number,
          value: order.total,
          currency: "MNT",
        },
        createdAt: now,
      })
      .onConflictDoNothing({ target: outbox.idempotencyKey });
  }

  return {
    paymentId,
    status: nextStatus,
    paid,
    balance: order.total - paid,
    idempotent: false,
  };
}, transaction);
