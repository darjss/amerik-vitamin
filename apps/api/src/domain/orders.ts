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
  CustomerId,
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
  moveStock,
  notify,
  schema,
  transaction,
  withdrawUnsent,
} from "@amerik/db";
import { and, eq, inArray, isNotNull, isNull, lt, ne, or, sum } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { sha256Hex } from "../http/crypto";
import { findCreditedPayment, findManualCredit } from "./khan-credit";
import { loadStoreConfig } from "./store";
import * as Option from "effect/Option";
import { tugrik, ubDate, ubMinuteOfDay } from "../providers/outbox";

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

const SELF_SERVE = new Set<OrderSource>(["messenger_bot", "web", "brand_site"]);

const WEB_PREPAY_ONLY = new Set<OrderSource>(["web", "brand_site"]);

type Lines = PlaceOrder["lines"];

const now = DateTime.now.pipe(Effect.map(DateTime.toDateUtc));

export const checkLines = Effect.fn("orders.checkLines")(function* checkLines(
  source: OrderSource,
  lines: ReadonlyArray<Lines[number]>,
) {
  yield* Effect.fail(new InvalidOrder({ reason: "duplicate_line" })).pipe(
    Effect.when(Effect.succeed(new Set(lines.map((line) => line.productId)).size !== lines.length)),
  );
  yield* Effect.fail(new InvalidOrder({ reason: "price_override" })).pipe(
    Effect.when(
      Effect.succeed(SELF_SERVE.has(source) && lines.some((line) => line.unitPrice !== undefined)),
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

export const totalOf = (
  lines: ReadonlyArray<{ quantity: number; unitPrice: number }>,
  fee: number,
) => lines.reduce((total, line) => total + line.quantity * line.unitPrice, fee);

export const lockOrder = Effect.fn("lockOrder")(function* lockOrder(orderId: OrderId) {
  const db = yield* Database;
  const [order] = yield* db.select().from(orders).where(eq(orders.id, orderId)).for("update");

  return yield* Effect.fromNullishOr(order).pipe(
    Effect.mapError(() => new OrderNotFound({ orderId })),
  );
});

type LockedOrder = typeof orders.$inferSelect;

export const findDispatch = Effect.fn("orders.findDispatch")(function* findDispatch(
  order: LockedOrder,
  provider: "tu_delivery" | "local_courier",
) {
  const db = yield* Database;

  const [customer] =
    order.customerId === null
      ? []
      : yield* db
          .select({ phone: customers.phone })
          .from(customers)
          .where(eq(customers.id, order.customerId));

  const phone = customer?.phone ?? "";
  const address = order.address ?? "";

  const fingerprint = yield* sha256Hex(`${order.id}|${address.trim()}|${phone.trim()}|${provider}`);

  const [existing] = yield* db
    .select()
    .from(deliveryDispatches)
    .where(
      and(
        eq(deliveryDispatches.orderId, order.id),
        eq(deliveryDispatches.fingerprint, fingerprint),
      ),
    );

  return { phone, address, fingerprint, existing: Option.fromNullishOr(existing) };
});

const LONGEST_TU_BATCH = { minutes: 10 };

export const unansweredByTu = Effect.fn("orders.unansweredByTu")(function* unansweredByTu(
  orderId: OrderId,
) {
  const batchIsOver = DateTime.toDateUtc(DateTime.subtract(yield* DateTime.now, LONGEST_TU_BATCH));

  return and(
    eq(deliveryDispatches.orderId, orderId),
    eq(deliveryDispatches.provider, "tu_delivery"),
    eq(deliveryDispatches.status, "pending"),
    or(isNotNull(deliveryDispatches.dispatchedAt), lt(deliveryDispatches.createdAt, batchIsOver)),
  );
});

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

export const requireShippable = Effect.fn("orders.requireShippable")(function* requireShippable(
  order: LockedOrder,
) {
  const db = yield* Database;
  const orderId = order.id;

  yield* ensureMutable(order);
  yield* Effect.fail(new WrongOrderStatus({ orderId, status: order.status })).pipe(
    Effect.when(Effect.succeed(order.status === "new" && order.terms !== "cod")),
  );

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
});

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

export const logEvent = Effect.fn("logEvent")(function* logEvent(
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

export const abandonedReminderKey = (orderId: OrderId) => `abandoned_pay_reminder:${orderId}`;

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
  yield* withdrawUnsent(abandonedReminderKey(orderId));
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

const confirmToBuyer = Effect.fn("orders.confirmToBuyer")(function* confirmToBuyer(
  order: LockedOrder,
) {
  const db = yield* Database;
  const config = yield* loadStoreConfig();

  const paidAt = yield* DateTime.now;
  const beforeCutoff = ubMinuteOfDay(paidAt) < config.cutoffHourUb * 60 + config.cutoffMinuteUb;

  const deliveryDate =
    order.fulfillment === "courier"
      ? ubDate(beforeCutoff ? paidAt : DateTime.add(paidAt, { days: 1 }))
      : undefined;

  const buyers =
    order.customerId === null
      ? []
      : yield* db
          .select({ phone: customers.phone })
          .from(customers)
          .where(and(eq(customers.id, order.customerId), isNotNull(customers.phone)));

  yield* Effect.forEach(
    buyers,
    ({ phone }) =>
      notify("wesend_sms", `Amerik Vitamin: #${order.number} tulbur orloo.`, {
        idempotencyKey: `order_paid_sms:${order.id}`,
        payload: { phone, trackingOrderId: order.id, deliveryDate },
      }),
    { discard: true },
  );
});

export const settle = Effect.fn("settle")(function* settle(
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
    yield* confirmToBuyer(order).pipe(
      Effect.when(Effect.succeed(WEB_PREPAY_ONLY.has(order.source) && order.legacyId === null)),
    );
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

export const insertOrder = Effect.fn("orders.insertOrder")(function* insertOrder(
  details: Pick<
    typeof orders.$inferInsert,
    | "source"
    | "terms"
    | "fulfillment"
    | "address"
    | "notes"
    | "deliveryFee"
    | "placementKey"
    | "chatId"
  >,
  buyer: { readonly customerId: CustomerId | undefined },
  lines: ReadonlyArray<Effect.Success<ReturnType<typeof priceLines>>[number]>,
  actor: string,
  sale?: { readonly note: string; readonly prices: OrderEventData },
) {
  const db = yield* Database;
  const id = yield* newId(OrderId);
  const total = totalOf(lines, details.deliveryFee);

  const [inserted] = yield* db
    .insert(orders)
    .values({ ...details, ...buyer, id, status: "new", total, createdAt: yield* now })
    .returning({ number: orders.number });

  const order = yield* Effect.fromNullishOr(inserted).pipe(Effect.orDie);

  yield* db.insert(orderLines).values(lines.map((line) => ({ ...line, orderId: id })));
  yield* logEvent(id, "placed", actor, sale?.prices);

  yield* notify(
    "order_placed",
    `Шинэ захиалга #${order.number}: ${tugrik(total)}${sale?.note ?? ""}`,
  ).pipe(Effect.when(Effect.succeed(!WEB_PREPAY_ONLY.has(details.source))));

  return { orderId: id, number: order.number, total };
});

export const placeOrder = Effect.fn("placeOrder")(function* placeOrder(
  input: PlaceOrder,
  actor: string,
) {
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

  const customerId =
    input.phone === undefined
      ? undefined
      : yield* customerByPhone({ phone: input.phone, name: input.name, address: input.address });

  const { source, terms, fulfillment, address, notes } = input;

  return yield* insertOrder(
    { source, terms, fulfillment, address, notes, deliveryFee },
    { customerId },
    lines,
    actor,
  );
}, transaction);

export const editOrder = Effect.fn("editOrder")(function* editOrder(
  input: EditOrder,
  actor: string,
) {
  const db = yield* Database;
  const order = yield* lockOrder(input.orderId);

  yield* ensureMutable(order);
  yield* checkLines(order.source, input.lines ?? []);

  const before = yield* db.select().from(orderLines).where(eq(orderLines.orderId, order.id));

  const lines =
    input.lines === undefined
      ? before
      : yield* priceLines(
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
  const deliveryFee = input.deliveryFee ?? order.deliveryFee;
  const total = order.total + totalOf(lines, deliveryFee) - totalOf(before, order.deliveryFee);

  const customerId =
    input.phone === undefined
      ? order.customerId
      : yield* customerByPhone({
          phone: input.phone,
          address: (input.address ?? order.address) || undefined,
        });

  yield* Effect.gen(function* replaceLines() {
    yield* db.delete(orderLines).where(eq(orderLines.orderId, order.id));
    yield* db
      .insert(orderLines)
      .values(
        lines.map((line) => ({ ...line, orderId: order.id, unitCost: costs.get(line.productId) })),
      );
  }).pipe(Effect.when(Effect.succeed(input.lines !== undefined)));
  yield* db
    .update(orders)
    .set({
      total,
      deliveryFee,
      customerId,
      address: input.address ?? order.address,
      notes: input.notes ?? order.notes,
    })
    .where(eq(orders.id, order.id));

  yield* logEvent(order.id, "edited", actor, {
    before: { lines: before, deliveryFee: order.deliveryFee, total: order.total },
    after: { lines, deliveryFee, total },
  });

  const status = yield* settle(order, total, yield* paidSum(order.id), actor);

  return { total, status };
}, transaction);

const alertRefundOwed = Effect.fn("orders.alertRefundOwed")(function* alertRefundOwed(
  order: LockedOrder,
  payment: { readonly paymentId: PaymentId; readonly amount: number; readonly paid: number },
) {
  const cancelled = order.status === "cancelled";
  const refund = payment.paid - (cancelled ? 0 : order.total);

  yield* notify(
    "order_paid",
    cancelled
      ? `Цуцалсан захиалгад төлбөр орлоо #${order.number}: ${tugrik(payment.amount)}. Мөнгийг буцаах эсвэл захиалгыг сэргээнэ үү.`
      : `Илүү төлбөр орлоо #${order.number}: ${tugrik(payment.amount)}. Буцаах ${tugrik(refund)}.`,
    { idempotencyKey: `refund_owed:${payment.paymentId}` },
  ).pipe(Effect.when(Effect.succeed(payment.amount > 0 && refund > 0)));
});

export const recordPaymentInTx = Effect.fn("orders.recordPaymentInTx")(function* recordPaymentInTx(
  order: LockedOrder,
  input: Omit<RecordPayment, "orderId">,
  actor: string,
) {
  const db = yield* Database;
  const before = yield* paidSum(order.id);

  const [retried] =
    input.paymentId === undefined
      ? []
      : yield* db.select().from(payments).where(eq(payments.id, input.paymentId));

  const manual =
    retried === undefined &&
    input.method === "transfer" &&
    input.providerRef === undefined &&
    input.amount > 0;

  const credit = manual ? yield* findManualCredit(order, input.amount) : undefined;
  const providerRef = credit === undefined ? input.providerRef : `khan:${credit.sha256}`;

  const conflict = () => new PaymentConflict({ providerRef: providerRef ?? input.paymentId ?? "" });

  const [existing] =
    retried !== undefined
      ? [retried]
      : providerRef !== undefined
        ? yield* db.select().from(payments).where(eq(payments.providerRef, providerRef))
        : manual && before >= order.total
          ? yield* findCreditedPayment(order.id, input.amount)
          : [];

  return yield* Option.match(Option.fromNullishOr(existing), {
    onNone: () =>
      Effect.gen(function* record() {
        const paid = before + input.amount;
        yield* Effect.fail(new RefundExceedsPaid({ orderId: order.id, paid: before })).pipe(
          Effect.when(Effect.succeed(paid < 0)),
        );
        const paymentId = input.paymentId ?? (yield* newId(PaymentId));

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
          .onConflictDoNothing()
          .returning({ id: payments.id });

        yield* Effect.fromNullishOr(inserted).pipe(Effect.mapError(conflict));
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
        yield* alertRefundOwed(order, { paymentId, amount: input.amount, paid });

        return { paymentId, status, paid, idempotent: false };
      }),
    onSome: (row) =>
      Effect.succeed(row).pipe(
        Effect.filterOrFail(
          (payment) =>
            payment.orderId === order.id &&
            payment.amount === input.amount &&
            payment.method === input.method,
          conflict,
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

  yield* db
    .update(deliveryDispatches)
    .set({ status: "dispatched", dispatchedAt: yield* now })
    .where(and(eq(deliveryDispatches.orderId, orderId), eq(deliveryDispatches.status, "pending")));
  yield* requireShippable(order);
  yield* deductOrderStockOnce(order, actor);
  yield* setStatus(orderId, "shipped", actor);
}, transaction);

export const markDelivered = Effect.fn("markDelivered")(function* markDelivered(
  orderId: OrderId,
  actor: string,
) {
  const db = yield* Database;
  yield* lockOrder(orderId).pipe(
    Effect.filterOrFail(
      (order) => order.status === "shipped",
      (order) => new WrongOrderStatus({ orderId, status: order.status }),
    ),
  );
  yield* db
    .update(deliveryDispatches)
    .set({ status: "delivered", deliveredAt: yield* now })
    .where(
      and(eq(deliveryDispatches.orderId, orderId), ne(deliveryDispatches.status, "cancelled")),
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
