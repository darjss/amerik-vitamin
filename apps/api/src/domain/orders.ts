import {
  InvalidOrder,
  IncompletePackingLines,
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
  OrderSource,
  OrderStatus,
  PlaceOrder,
  ProductId,
  RecordPayment,
} from "@amerik/contracts";
import {
  customerByPhone,
  Database,
  dieOnDatabaseError,
  moveStock,
  notify,
  schema,
  transaction,
} from "@amerik/db";
import { and, asc, eq, gt, inArray, isNotNull, isNull, like, lte, sum } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { findManualCredit } from "./khan-credit";
import { loadStoreConfig } from "./store";
import * as Option from "effect/Option";
import { tugrik } from "../providers/outbox";

const {
  customers,
  deliveryDispatches,
  legacyOrderLines,
  khanBankCredits,
  orderEvents,
  orderLines,
  orders,
  payments,
  products,
} = schema;

const ABANDONED_REMINDER_MINUTES = 30;

const PREPAY_CANCEL_HOURS = 72;

const SELF_SERVE = new Set<OrderSource>(["messenger_bot", "web", "brand_site"]);

const WEB_PREPAY_ONLY = new Set<OrderSource>(["web", "brand_site"]);

type Lines = PlaceOrder["lines"];

const now = DateTime.now.pipe(Effect.map(DateTime.toDateUtc));

const checkLines = (source: OrderSource, lines: Lines) =>
  Effect.gen(function* checkLines() {
    yield* Effect.fail(new InvalidOrder({ reason: "duplicate_line" })).pipe(
      Effect.when(
        Effect.succeed(new Set(lines.map((line) => line.productId)).size !== lines.length),
      ),
    );
    yield* Effect.fail(new InvalidOrder({ reason: "price_override" })).pipe(
      Effect.when(
        Effect.succeed(
          SELF_SERVE.has(source) && lines.some((line) => line.unitPrice !== undefined),
        ),
      ),
    );
  });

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

  const prices = new Map<ProductId, number>(frozen);

  for (const row of current) prices.set(row.id, row.price);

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

export const lockOrder = Effect.fn("lockOrder")(function* lockOrder(orderId: OrderId) {
  const db = yield* Database;
  const [order] = yield* db.select().from(orders).where(eq(orders.id, orderId)).for("update");

  return yield* Effect.fromNullishOr(order).pipe(
    Effect.mapError(() => new OrderNotFound({ orderId })),
  );
});

type LockedOrder = typeof orders.$inferSelect;

export const ensureMutable = Effect.fn("orders.ensureMutable")(function* ensureMutable(
  order: LockedOrder,
) {
  const db = yield* Database;

  const pending = yield* db
    .select({ id: deliveryDispatches.id })
    .from(deliveryDispatches)
    .where(and(eq(deliveryDispatches.orderId, order.id), eq(deliveryDispatches.status, "pending")))
    .limit(1);

  yield* Effect.succeed(order).pipe(
    Effect.filterOrFail(
      (row) =>
        pending.length === 0 &&
        (row.status === "new" || row.status === "paid" || row.status === "ready_to_pack"),
      () => new WrongOrderStatus({ orderId: order.id, status: order.status }),
    ),
  );
});

export const requirePackingLines = Effect.fn("orders.requirePackingLines")(
  function* requirePackingLines(orderId: OrderId) {
    const db = yield* Database;

    const [lines, unknown] = yield* Effect.all([
      db
        .select({ productId: orderLines.productId })
        .from(orderLines)
        .where(eq(orderLines.orderId, orderId))
        .limit(1),
      db
        .select({ id: legacyOrderLines.id })
        .from(legacyOrderLines)
        .where(and(eq(legacyOrderLines.orderId, orderId), isNull(legacyOrderLines.productId)))
        .limit(1),
    ]);

    yield* Effect.fail(new IncompletePackingLines({ orderId })).pipe(
      Effect.when(Effect.succeed(lines.length === 0 || unknown.length > 0)),
    );
  },
);

export const paidSum = Effect.fn("paidSum")(function* paidSum(orderId: OrderId) {
  const db = yield* Database;

  const [row] = yield* db
    .select({ paid: sum(payments.amount).mapWith(Number) })
    .from(payments)
    .where(eq(payments.orderId, orderId));

  return row?.paid ?? 0;
});

export const owed = (order: { readonly id: OrderId; readonly total: number }) =>
  Effect.map(paidSum(order.id), (paid) => order.total - paid);

const logEvent = Effect.fn("logEvent")(function* logEvent(
  orderId: OrderId,
  type: OrderEventType,
  actor: string,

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

export const setStatus = Effect.fn("setStatus")(function* setStatus(
  orderId: OrderId,
  status: Exclude<OrderStatus, "new">,
  actor: string,
) {
  const db = yield* Database;

  yield* db
    .update(orders)
    .set(
      status === "cancelled"
        ? { status, cancelledAt: yield* now, stockDeductedAt: null }
        : { status },
    )
    .where(eq(orders.id, orderId));
  yield* logEvent(orderId, status, actor);
});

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
        Effect.flatMap((product) =>
          reason === "sale"
            ? db
                .update(orderLines)
                .set({ unitCost: product.cost })
                .where(
                  and(eq(orderLines.orderId, orderId), eq(orderLines.productId, line.productId)),
                )
                .pipe(Effect.asVoid)
            : Effect.void,
        ),
      ),
    { discard: true },
  );
});

export const deductOrderStockOnce = Effect.fn("orders.deductOrderStockOnce")(
  function* deductOrderStockOnce(order: LockedOrder, actor: string) {
    const db = yield* Database;

    const updated = yield* db
      .update(orders)
      .set({ stockDeductedAt: yield* now })
      .where(and(eq(orders.id, order.id), isNull(orders.stockDeductedAt)))
      .returning({ id: orders.id });

    yield* moveLines(order.id, "sale", actor).pipe(Effect.when(Effect.succeed(updated.length > 0)));

    return updated.length > 0;
  },
);

const settle = Effect.fn("settle")(function* settle(
  order: LockedOrder,
  total: number,
  paid: number,
  actor: string,
) {
  const covered = paid >= total && order.status !== "cancelled";
  const becomesPaid = covered && order.status === "new" && order.terms === "prepay";
  yield* Effect.gen(function* confirmPrepay() {
    yield* deductOrderStockOnce(order, actor);
    yield* setStatus(order.id, "paid", actor);
  }).pipe(Effect.when(Effect.succeed(becomesPaid)));
  yield* Effect.gen(function* notifyPaid() {
    yield* notify("order_paid", `Төлбөр орлоо #${order.number}: ${tugrik(paid)}`, {
      idempotencyKey: `order_paid:${order.id}`,
    });
    yield* notify("capi_purchase", `CAPI Purchase #${order.number}`, {
      idempotencyKey: `capi_purchase:${order.id}`,
      payload: { orderId: order.id, orderNumber: order.number, value: total, currency: "MNT" },
    });
  }).pipe(Effect.when(Effect.succeed(covered)));
  const status: OrderStatus = becomesPaid ? "paid" : order.status;

  return status;
});

export const placeOrder = Effect.fn("placeOrder")(function* placeOrder(
  input: PlaceOrder,
  actor: string,
) {
  const db = yield* Database;

  yield* checkLines(input.source, input.lines);

  yield* Effect.fail(new InvalidOrder({ reason: "cod_not_allowed" })).pipe(
    Effect.when(Effect.succeed(input.terms === "cod" && WEB_PREPAY_ONLY.has(input.source))),
  );
  const lines = yield* priceLines(input.lines, new Map());
  const isPickupOrStore = input.fulfillment === "pickup" || input.fulfillment === "in_store";

  const deliveryFee = isPickupOrStore
    ? 0
    : SELF_SERVE.has(input.source)
      ? (yield* loadStoreConfig()).deliveryFee
      : input.deliveryFee;

  const total = totalOf(lines, deliveryFee);

  const customerId =
    input.phone === undefined
      ? undefined
      : yield* customerByPhone({ phone: input.phone, name: input.name, address: input.address });

  const id = yield* newId(OrderId);

  const [inserted] = yield* db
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
      deliveryFee,
      total,
      createdAt: yield* now,
    })
    .returning({ number: orders.number });

  const order = yield* Effect.fromNullishOr(inserted).pipe(Effect.orDie);

  yield* db.insert(orderLines).values(lines.map((line) => ({ ...line, orderId: id })));
  yield* logEvent(id, "placed", actor);

  yield* notify("order_placed", `Шинэ захиалга #${order.number}: ${tugrik(total)}`).pipe(
    Effect.when(Effect.succeed(!WEB_PREPAY_ONLY.has(input.source))),
  );

  return { orderId: id, number: order.number, total };
}, transaction);

export const editOrder = Effect.fn("editOrder")(function* editOrder(
  input: EditOrder,
  actor: string,
) {
  const db = yield* Database;
  const order = yield* lockOrder(input.orderId);

  yield* ensureMutable(order);
  yield* checkLines(order.source, input.lines);

  const before = yield* db.select().from(orderLines).where(eq(orderLines.orderId, order.id));

  const lines = yield* priceLines(
    input.lines,
    new Map(before.map((line) => [line.productId, line.unitPrice])),
  );

  const was = new Map(before.map((line) => [line.productId, line.quantity]));
  const will = new Map(lines.map((line) => [line.productId, line.quantity]));

  const changes = [...new Set([...was.keys(), ...will.keys()])].toSorted().flatMap((productId) => {
    const change = (was.get(productId) ?? 0) - (will.get(productId) ?? 0);

    return change === 0 ? [] : [{ productId, change }];
  });

  const moved =
    order.stockDeductedAt !== null
      ? yield* Effect.forEach(changes, ({ productId, change }) =>
          moveStock({ productId, change, reason: "edit", orderId: order.id, actor }).pipe(
            Effect.map((product) => ({ productId, cost: product.cost })),
          ),
        )
      : [];

  const costs = new Map(moved.map((row) => [row.productId, row.cost]));

  for (const line of before) costs.set(line.productId, line.unitCost);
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

  yield* logEvent(order.id, "edited", actor, {
    before: { lines: before, deliveryFee: order.deliveryFee, total: order.total },
    after: { lines, deliveryFee: input.deliveryFee, total },
  });

  const status = yield* settle(order, total, yield* paidSum(order.id), actor);

  return { total, status };
}, transaction);

export const recordPaymentInTx = Effect.fn("orders.recordPaymentInTx")(function* recordPaymentInTx(
  order: LockedOrder,
  input: Omit<RecordPayment, "orderId">,
  actor: string,
) {
  const db = yield* Database;
  const before = yield* paidSum(order.id);
  const manual = input.method === "transfer" && input.providerRef === undefined && input.amount > 0;
  const credit = manual ? yield* findManualCredit(order, input.amount) : undefined;
  const providerRef = credit === undefined ? input.providerRef : `khan:${credit.sha256}`;

  const [existing] =
    providerRef !== undefined
      ? yield* db.select().from(payments).where(eq(payments.providerRef, providerRef))
      : manual && before >= order.total
        ? yield* db
            .select()
            .from(payments)
            .where(
              and(
                eq(payments.orderId, order.id),
                eq(payments.method, "transfer"),
                eq(payments.amount, input.amount),
                like(payments.providerRef, "khan:%"),
              ),
            )
            .limit(1)
        : [];

  return yield* Option.match(Option.fromNullishOr(existing), {
    onNone: () =>
      Effect.gen(function* record() {
        const paid = before + input.amount;
        yield* Effect.fail(new RefundExceedsPaid({ orderId: order.id, paid: before })).pipe(
          Effect.when(Effect.succeed(paid < 0)),
        );
        const paymentId = yield* newId(PaymentId);

        const [inserted] = yield* db
          .insert(payments)
          .values({
            id: paymentId,
            orderId: order.id,
            amount: input.amount,
            method: input.method,
            providerRef,
            actor,
            createdAt: yield* now,
          })
          .onConflictDoNothing({ target: payments.providerRef })
          .returning({ id: payments.id });

        yield* Effect.fromNullishOr(inserted).pipe(
          Effect.mapError(() => new PaymentConflict({ providerRef: providerRef ?? "" })),
        );
        yield* credit === undefined
          ? Effect.void
          : db
              .update(khanBankCredits)
              .set({ paymentId, matchedOrderId: order.id })
              .where(eq(khanBankCredits.id, credit.id));
        yield* logEvent(order.id, "payment_recorded", actor, {
          paymentId,
          amount: input.amount,
          method: input.method,
        });
        const status = yield* settle(order, order.total, paid, actor);

        return { paymentId, status, paid, idempotent: false };
      }),
    onSome: (row) =>
      Effect.succeed(row).pipe(
        Effect.filterOrFail(
          (payment) =>
            payment.orderId === order.id &&
            payment.amount === input.amount &&
            payment.method === input.method,
          () => new PaymentConflict({ providerRef: providerRef ?? "" }),
        ),
        Effect.map((payment) => ({
          paymentId: payment.id,
          status: order.status,
          paid: before,
          idempotent: true,
        })),
      ),
  });
});

export const recordPayment = Effect.fn("recordPayment")(function* recordPayment(
  input: RecordPayment,
  actor: string,
) {
  const order = yield* lockOrder(input.orderId);
  const { paymentId, status } = yield* recordPaymentInTx(order, input, actor);

  return { paymentId, status };
}, transaction);

export const markShipped = Effect.fn("markShipped")(function* markShipped(
  orderId: OrderId,
  actor: string,
) {
  const db = yield* Database;
  const order = yield* lockOrder(orderId);
  yield* ensureMutable(order);
  yield* Effect.fail(new WrongOrderStatus({ orderId, status: order.status })).pipe(
    Effect.when(Effect.succeed(order.status === "new" && order.terms !== "cod")),
  );
  yield* requirePackingLines(orderId);
  yield* deductOrderStockOnce(order, actor);
  yield* setStatus(orderId, "shipped", actor);

  const [customer] =
    order.customerId === null
      ? []
      : yield* db
          .select({ phone: customers.phone })
          .from(customers)
          .where(eq(customers.id, order.customerId))
          .limit(1);

  yield* notify(
    "order_dispatched",
    `Amerik Vitamin: Zahialga #${order.number} hurgeltend garlaa.`,
    {
      idempotencyKey: `order_dispatched:${orderId}`,
      payload: {
        orderId,
        orderNumber: order.number,
        phone: customer?.phone ?? null,
        provider: "manual",
      },
    },
  );
}, transaction);

export const markDelivered = Effect.fn("markDelivered")(function* markDelivered(
  orderId: OrderId,
  actor: string,
) {
  yield* lockOrder(orderId).pipe(
    Effect.filterOrFail(
      (order) => order.status === "shipped",
      (order) => new WrongOrderStatus({ orderId, status: order.status }),
    ),
  );
  yield* setStatus(orderId, "delivered", actor);
}, transaction);

export const cancelOrder = Effect.fn("cancelOrder")(function* cancelOrder(
  orderId: OrderId,
  actor: string,
) {
  const order = yield* lockOrder(orderId);
  yield* ensureMutable(order);
  yield* moveLines(orderId, "cancel", actor).pipe(
    Effect.when(Effect.succeed(order.stockDeductedAt !== null)),
  );
  yield* setStatus(orderId, "cancelled", actor);
}, transaction);

export const remindAbandonedCheckouts = Effect.fn("orders.remindAbandonedCheckouts")(
  function* remindAbandonedCheckouts() {
    const db = yield* Database;
    const current = yield* DateTime.now;

    const remindBefore = DateTime.toDateUtc(
      DateTime.subtract(current, { minutes: ABANDONED_REMINDER_MINUTES }),
    );

    const expireAfter = DateTime.toDateUtc(
      DateTime.subtract(current, { hours: PREPAY_CANCEL_HOURS }),
    );

    const candidates = yield* db
      .select({
        id: orders.id,
        number: orders.number,
        total: orders.total,
        phone: customers.phone,
      })
      .from(orders)
      .innerJoin(customers, eq(customers.id, orders.customerId))
      .where(
        and(
          eq(orders.status, "new"),
          eq(orders.terms, "prepay"),
          isNotNull(customers.phone),
          lte(orders.createdAt, remindBefore),
          gt(orders.createdAt, expireAfter),
        ),
      )
      .orderBy(asc(orders.createdAt))
      .limit(50);

    yield* Effect.forEach(
      candidates,
      (order) =>
        Effect.gen(function* maybeRemind() {
          const paid = yield* paidSum(order.id);
          yield* notify(
            "abandoned_pay_reminder",
            `Amerik Vitamin: Zahialga #${order.number} (${tugrik(order.total)}) tulbur huleej baina.`,
            {
              idempotencyKey: `abandoned_pay_reminder:${order.id}`,
              payload: {
                orderId: order.id,
                orderNumber: order.number,
                phone: order.phone,
                total: order.total,
              },
            },
          ).pipe(Effect.when(Effect.succeed(paid === 0)));
        }),
      { discard: true },
    );
  },
  dieOnDatabaseError,
);

export const cancelExpiredPrepayOrders = Effect.fn("orders.cancelExpiredPrepayOrders")(
  function* cancelExpiredPrepayOrders() {
    const db = yield* Database;
    const current = yield* DateTime.now;
    const cutoff = DateTime.toDateUtc(DateTime.subtract(current, { hours: PREPAY_CANCEL_HOURS }));

    const expired = yield* db
      .select({ id: orders.id })
      .from(orders)
      .where(
        and(eq(orders.status, "new"), eq(orders.terms, "prepay"), lte(orders.createdAt, cutoff)),
      )
      .orderBy(asc(orders.createdAt))
      .limit(50);

    yield* Effect.forEach(
      expired,
      (order) =>
        Effect.gen(function* maybeCancel() {
          const paid = yield* paidSum(order.id);
          yield* cancelOrder(order.id, "system:auto-cancel").pipe(
            Effect.when(Effect.succeed(paid === 0)),
            Effect.catchTags({
              OrderNotFound: () => Effect.void,
              WrongOrderStatus: () => Effect.void,
            }),
          );
        }),
      { discard: true },
    );
  },
  dieOnDatabaseError,
);
