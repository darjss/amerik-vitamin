import {
  InvalidOrder,
  newId,
  OrderEventId,
  OrderId,
  OrderNotFound,
  PaymentConflict,
  PaymentId,
  ProductUnavailable,
  RefundExceedsPaid,
  WrongOrderStatus,
} from "@amerik/contracts";
import type {
  EditOrder,
  OrderEventData,
  OrderEventType,
  OrderNumber,
  OrderSource,
  OrderStatus,
  PlaceOrder,
  ProductId,
  RecordPayment,
} from "@amerik/contracts";
import { customerByPhone, Database, moveStock, notify, schema, transaction } from "@amerik/db";
import { and, eq, inArray, isNull, sum } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { tugrik } from "./outbox";

// The rules behind every function here: docs/COMMERCE-RULES.md.
const { orderEvents, orderLines, orders, payments, products } = schema;

/** The bot and the websites: catalog prices only. */
const SELF_SERVE = new Set<OrderSource>(["messenger_bot", "web", "brand_site"]);

/** Websites are strictly prepay-only; Messenger bot may place COD (Decision #6). */
const WEB_PREPAY_ONLY = new Set<OrderSource>(["web", "brand_site"]);

type Lines = PlaceOrder["lines"];

const now = DateTime.now.pipe(Effect.map(DateTime.toDateUtc));

const checkLines = (source: OrderSource, lines: Lines) => {
  if (new Set(lines.map((line) => line.productId)).size !== lines.length) {
    return Effect.fail(new InvalidOrder({ reason: "duplicate_line" }));
  }

  if (SELF_SERVE.has(source) && lines.some((line) => line.unitPrice !== undefined)) {
    return Effect.fail(new InvalidOrder({ reason: "price_override" }));
  }

  return Effect.void;
};

/**
 * Prices each line: its override, else the price frozen on the order, else
 * the product's price now. A product new to the order must exist and not be archived.
 */
const priceLines = Effect.fn("priceLines")(function* priceLines(
  lines: Lines,
  frozen: ReadonlyMap<ProductId, number>,
) {
  const db = yield* Database;
  const added = lines.map((line) => line.productId).filter((id) => !frozen.has(id));

  const current =
    added.length === 0
      ? []
      : yield* db
          .select({ id: products.id, price: products.price })
          .from(products)
          .where(and(inArray(products.id, added), isNull(products.archivedAt)));

  const prices = new Map([...current.map(({ id, price }) => [id, price] as const), ...frozen]);

  return yield* Effect.forEach(lines, (line) => {
    const price = prices.get(line.productId);

    return price === undefined
      ? Effect.fail(new ProductUnavailable({ productId: line.productId }))
      : Effect.succeed({
          productId: line.productId,
          quantity: line.quantity,
          unitPrice: line.unitPrice ?? price,
        });
  });
});

const totalOf = (lines: ReadonlyArray<{ quantity: number; unitPrice: number }>, fee: number) =>
  lines.reduce((total, line) => total + line.quantity * line.unitPrice, fee);

/** Every order write starts here: the row lock serializes edits, payments and status changes. */
export const lockOrder = Effect.fn("lockOrder")(function* lockOrder(orderId: OrderId) {
  const db = yield* Database;
  const [order] = yield* db.select().from(orders).where(eq(orders.id, orderId)).for("update");

  if (order === undefined) return yield* new OrderNotFound({ orderId });

  return order;
});

const paidSum = Effect.fn("paidSum")(function* paidSum(orderId: OrderId) {
  const db = yield* Database;

  const [row] = yield* db
    .select({ paid: sum(payments.amount).mapWith(Number) })
    .from(payments)
    .where(eq(payments.orderId, orderId));

  return row?.paid ?? 0;
});

/** What the order still owes. Negative when it is overpaid. */
export const owed = (order: { readonly id: OrderId; readonly total: number }) =>
  Effect.map(paidSum(order.id), (paid) => order.total - paid);

const logEvent = Effect.fn("logEvent")(function* logEvent(
  orderId: OrderId,
  type: OrderEventType,
  actor: string,
  // What the timeline shows and [undo] restores.
  data?: OrderEventData,
) {
  const db = yield* Database;

  yield* db.insert(orderEvents).values({
    id: yield* newId(OrderEventId),
    orderId,
    type,
    actor,
    data,
    createdAt: yield* now,
  });
});

const setStatus = Effect.fn("setStatus")(function* setStatus(
  orderId: OrderId,
  status: Exclude<OrderStatus, "new" | "ready_to_pack">,
  actor: string,
) {
  const db = yield* Database;

  yield* db.update(orders).set({ status }).where(eq(orders.id, orderId));
  yield* logEvent(orderId, status, actor);
});

/**
 * Moves stock by `sign × quantity` for every line, in product-id order so two
 * transactions never lock the same products in opposite orders.
 */
const moveLines = Effect.fn("moveLines")(function* moveLines(
  orderId: OrderId,
  reason: "sale" | "cancel",
  actor: string,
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
        change: reason === "sale" ? -line.quantity : line.quantity,
        reason,
        orderId,
        actor,
      }).pipe(
        // A sold line records the product's cost at the moment stock moves.
        Effect.flatMap((product) =>
          reason === "sale"
            ? db
                .update(orderLines)
                .set({ unitCost: product.cost })
                .where(
                  and(eq(orderLines.orderId, orderId), eq(orderLines.productId, line.productId)),
                )
            : Effect.void,
        ),
      ),
    { discard: true },
  );
});

/** Stock goes down once when an order first leaves `new` or enters `paid`/`shipped`. */
const leaveNew = Effect.fn("leaveNew")(function* leaveNew(
  order: { readonly id: OrderId; readonly stockDeductedAt: Date | null },
  status: "paid" | "shipped",
  actor: string,
) {
  const db = yield* Database;

  if (order.stockDeductedAt === null) {
    yield* moveLines(order.id, "sale", actor);
    yield* db
      .update(orders)
      .set({ stockDeductedAt: yield* now })
      .where(eq(orders.id, order.id));
  }

  yield* setStatus(order.id, status, actor);
});

/** A `new` order with money on it becomes `paid` once its balance reaches zero or below. */
const settle = Effect.fn("settle")(function* settle(
  order: {
    readonly id: OrderId;
    readonly number: OrderNumber;
    readonly status: OrderStatus;
    readonly stockDeductedAt: Date | null;
  },
  total: number,
  paid: number,
  actor: string,
) {
  if (order.status !== "new" || paid <= 0 || paid < total) return order.status;

  yield* leaveNew(order, "paid", actor);
  yield* notify("order_paid", `Төлбөр орлоо #${order.number}: ${tugrik(paid)}`);
  yield* notify("capi_purchase", `CAPI Purchase #${order.number}`, {
    idempotencyKey: `capi_purchase:${order.id}`,
    payload: {
      orderId: order.id,
      orderNumber: order.number,
      value: total,
      currency: "MNT",
    },
  });

  return "paid" as const;
});

export const placeOrder = Effect.fn("placeOrder")(function* placeOrder(
  input: PlaceOrder,
  actor: string,
) {
  const db = yield* Database;

  yield* checkLines(input.source, input.lines);

  if (input.terms === "cod" && WEB_PREPAY_ONLY.has(input.source)) {
    return yield* new InvalidOrder({ reason: "cod_not_allowed" });
  }

  const lines = yield* priceLines(input.lines, new Map());
  const total = totalOf(lines, input.deliveryFee);

  const customerId =
    input.phone === undefined
      ? undefined
      : yield* customerByPhone({ phone: input.phone, name: input.name, address: input.address });

  const id = yield* newId(OrderId);

  const [order] = yield* db
    .insert(orders)
    .values({
      id,
      customerId,
      status: "new",
      terms: input.terms,
      source: input.source,
      fulfillment: input.fulfillment,
      address: input.address,
      notes: input.notes,
      deliveryFee: input.deliveryFee,
      total,
      createdAt: yield* now,
    })
    .returning({ number: orders.number });

  if (order === undefined) return yield* Effect.die("placeOrder: the insert returned no row");

  yield* db.insert(orderLines).values(lines.map((line) => ({ ...line, orderId: id })));
  yield* logEvent(id, "placed", actor);

  // Decision #3: silence unpaid web/brand_site abandoned checkouts.
  if (!WEB_PREPAY_ONLY.has(input.source)) {
    yield* notify("order_placed", `Шинэ захиалга #${order.number}: ${tugrik(total)}`);
  }

  return { orderId: id, number: order.number, total };
}, transaction);

/** Allowed until shipped. Stock that already moved follows the difference; the status stays. */
export const editOrder = Effect.fn("editOrder")(function* editOrder(
  input: EditOrder,
  actor: string,
) {
  const db = yield* Database;
  const order = yield* lockOrder(input.orderId);

  if (order.status !== "new" && order.status !== "paid") {
    return yield* new WrongOrderStatus({ orderId: order.id, status: order.status });
  }

  yield* checkLines(order.source, input.lines);

  const before = yield* db.select().from(orderLines).where(eq(orderLines.orderId, order.id));

  const lines = yield* priceLines(
    input.lines,
    new Map(before.map((line) => [line.productId, line.unitPrice])),
  );

  const was = new Map(before.map((line) => [line.productId, line.quantity]));
  const will = new Map(lines.map((line) => [line.productId, line.quantity]));

  // Product-id order, so concurrent writes lock stock rows the same way.
  const changes = [...new Set([...was.keys(), ...will.keys()])].toSorted().flatMap((productId) => {
    const change = (was.get(productId) ?? 0) - (will.get(productId) ?? 0);

    return change === 0 ? [] : [{ productId, change }];
  });

  const moved =
    order.stockDeductedAt !== null
      ? yield* Effect.forEach(changes, ({ productId, change }) =>
          moveStock({ productId, change, reason: "edit", orderId: order.id, actor }).pipe(
            Effect.map((product) => [productId, product.cost] as const),
          ),
        )
      : [];

  // A kept line keeps its cost; an added one takes the product's current cost.
  const costs = new Map([
    ...moved,
    ...before.map((line) => [line.productId, line.unitCost] as const),
  ]);

  const total = totalOf(lines, input.deliveryFee);

  yield* db.delete(orderLines).where(eq(orderLines.orderId, order.id));
  yield* db
    .insert(orderLines)
    .values(
      lines.map((line) => ({ ...line, orderId: order.id, unitCost: costs.get(line.productId) })),
    );
  yield* db
    .update(orders)
    .set({
      total,
      deliveryFee: input.deliveryFee,
      address: input.address ?? order.address,
      notes: input.notes ?? order.notes,
    })
    .where(eq(orders.id, order.id));

  // The edit's before and after, for the timeline and [undo].
  yield* logEvent(order.id, "edited", actor, {
    before: { lines: before, deliveryFee: order.deliveryFee, total: order.total },
    after: { lines, deliveryFee: input.deliveryFee, total },
  });

  const status = yield* settle(order, total, yield* paidSum(order.id), actor);

  return { total, status };
}, transaction);

/**
 * Money is recorded whatever the status: a QPay callback after auto-cancel
 * still happened, and shows as a refund owed. Replaying a provider
 * transaction returns the payment already recorded.
 */
export const recordPayment = Effect.fn("recordPayment")(function* recordPayment(
  input: RecordPayment,
  actor: string,
) {
  const db = yield* Database;
  const order = yield* lockOrder(input.orderId);

  if (input.providerRef !== undefined) {
    const [existing] = yield* db
      .select()
      .from(payments)
      .where(eq(payments.providerRef, input.providerRef));

    if (existing !== undefined) {
      if (existing.orderId !== order.id || existing.amount !== input.amount) {
        return yield* new PaymentConflict({ providerRef: input.providerRef });
      }

      return { paymentId: existing.id, status: order.status };
    }
  }

  const before = yield* paidSum(order.id);
  const paid = before + input.amount;

  if (paid < 0) return yield* new RefundExceedsPaid({ orderId: order.id, paid: before });

  const paymentId = yield* newId(PaymentId);

  yield* db.insert(payments).values({
    id: paymentId,
    orderId: order.id,
    amount: input.amount,
    method: input.method,
    providerRef: input.providerRef,
    actor,
    createdAt: yield* now,
  });
  yield* logEvent(order.id, "payment_recorded", actor, {
    paymentId,
    amount: input.amount,
    method: input.method,
  });

  return { paymentId, status: yield* settle(order, order.total, paid, actor) };
}, transaction);

/** `paid` ships. A COD order ships from `new`, unpaid, and its stock moves once. */
export const markShipped = Effect.fn("markShipped")(function* markShipped(
  orderId: OrderId,
  actor: string,
) {
  const order = yield* lockOrder(orderId);

  if (order.status === "paid" || order.status === "ready_to_pack") {
    return yield* leaveNew(order, "shipped", actor);
  }

  if (order.status === "new" && order.terms === "cod") {
    return yield* leaveNew(order, "shipped", actor);
  }

  return yield* new WrongOrderStatus({ orderId: order.id, status: order.status });
}, transaction);

export const markDelivered = Effect.fn("markDelivered")(function* markDelivered(
  orderId: OrderId,
  actor: string,
) {
  const order = yield* lockOrder(orderId);

  if (order.status !== "shipped") {
    return yield* new WrongOrderStatus({ orderId: order.id, status: order.status });
  }

  yield* setStatus(order.id, "delivered", actor);
}, transaction);

/** From `new` or `paid`. A paid order's stock comes back; its payments now show as a refund owed. */
export const cancelOrder = Effect.fn("cancelOrder")(function* cancelOrder(
  orderId: OrderId,
  actor: string,
) {
  const order = yield* lockOrder(orderId);

  if (order.status !== "new" && order.status !== "paid") {
    return yield* new WrongOrderStatus({ orderId: order.id, status: order.status });
  }

  if (order.stockDeductedAt !== null) yield* moveLines(order.id, "cancel", actor);

  yield* setStatus(order.id, "cancelled", actor);
}, transaction);
