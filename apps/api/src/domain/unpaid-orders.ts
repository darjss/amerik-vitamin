import type { OrderId } from "@amerik/contracts";
import { Database, dieOnDatabaseError, notify, schema, transaction } from "@amerik/db";
import { and, asc, eq, gt, inArray, isNotNull, isNull, lte } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import type * as Redacted from "effect/Redacted";

import { createPaymentLinkInTx } from "../http/payment-links";
import { nothingPaid, reminderHoursOpen, tugrik } from "../providers/outbox";
import { checkQPayInvoices } from "../providers/qpay";
import { abandonedReminderKey, cancelOrder, lockOrder, paidSum } from "./orders";
import { loadStoreConfig } from "./store";

const { customers, orders, outbox, payments } = schema;

const ABANDONED_REMINDER_MINUTES = 30;

const REMINDERS_PER_RUN = 10;

const prepayCutoff = Effect.fn("orders.prepayCutoff")(function* prepayCutoff() {
  const { autoCancelPrepayHours } = yield* loadStoreConfig();

  return DateTime.toDateUtc(
    DateTime.subtract(yield* DateTime.now, { hours: autoCancelPrepayHours }),
  );
});

const awaitingPrepay = and(
  eq(orders.status, "new"),
  eq(orders.terms, "prepay"),
  isNull(orders.legacyId),
);

const lockUnpaidOrder = Effect.fn("orders.lockUnpaidOrder")(function* lockUnpaidOrder(
  orderId: OrderId,
) {
  const order = yield* lockOrder(orderId);
  const paid = yield* paidSum(orderId);

  return { order, unpaid: order.status === "new" && paid === 0 };
});

const queueReminder = Effect.fn("orders.queueReminder")(function* queueReminder(
  orderId: OrderId,
  phone: string | null,
  storeUrl: string,
  secret: Redacted.Redacted<string>,
) {
  const { order, unpaid } = yield* lockUnpaidOrder(orderId);

  yield* Effect.gen(function* queue() {
    const link = yield* createPaymentLinkInTx(orderId, secret);
    const url = new URL(`/pay/${link.code}`, storeUrl).href;

    yield* notify(
      "abandoned_pay_reminder",
      `Amerik Vitamin: #${order.number}, ${tugrik(order.total)} tulbur huleej baina. ${url}`,
      {
        idempotencyKey: abandonedReminderKey(orderId),
        payload: { orderId, orderNumber: order.number, phone, total: order.total },
      },
    );
  }).pipe(Effect.when(Effect.succeed(unpaid)));
}, transaction);

export const remindAbandonedCheckouts = Effect.fn("orders.remindAbandonedCheckouts")(
  function* remindAbandonedCheckouts(storeUrl: string, secret: Redacted.Redacted<string>) {
    const db = yield* Database;
    const current = yield* DateTime.now;

    const remindBefore = DateTime.toDateUtc(
      DateTime.subtract(current, { minutes: ABANDONED_REMINDER_MINUTES }),
    );

    const expireAfter = yield* prepayCutoff();

    const candidates =
      storeUrl === "" || !reminderHoursOpen(current)
        ? []
        : yield* db
            .select({ id: orders.id, phone: customers.phone })
            .from(orders)
            .innerJoin(customers, eq(customers.id, orders.customerId))
            .leftJoin(payments, eq(payments.orderId, orders.id))
            .where(
              and(
                awaitingPrepay,
                isNotNull(customers.phone),
                lte(orders.createdAt, remindBefore),
                gt(orders.createdAt, expireAfter),
              ),
            )
            .groupBy(orders.id, customers.id)
            .having(nothingPaid)
            .orderBy(asc(orders.createdAt));

    const reminded = yield* db
      .select({ key: outbox.idempotencyKey })
      .from(outbox)
      .where(
        inArray(
          outbox.idempotencyKey,
          candidates.map((order) => abandonedReminderKey(order.id)),
        ),
      );

    const remindedKeys = new Set(reminded.map((row) => row.key));

    yield* Effect.forEach(
      candidates
        .filter((order) => !remindedKeys.has(abandonedReminderKey(order.id)))
        .slice(0, REMINDERS_PER_RUN),
      (order) =>
        queueReminder(order.id, order.phone, storeUrl, secret).pipe(
          Effect.catchTag("OrderNotFound", () => Effect.void),
        ),
      { discard: true },
    );
  },
  dieOnDatabaseError,
);

const cancelIfUnpaid = Effect.fn("orders.cancelIfUnpaid")(function* cancelIfUnpaid(
  orderId: OrderId,
) {
  const { unpaid } = yield* lockUnpaidOrder(orderId);

  yield* cancelOrder(orderId, "system:auto-cancel").pipe(Effect.when(Effect.succeed(unpaid)));
}, transaction);

export const cancelExpiredPrepayOrders = Effect.fn("orders.cancelExpiredPrepayOrders")(
  function* cancelExpiredPrepayOrders() {
    const db = yield* Database;
    const cutoff = yield* prepayCutoff();

    const expired = yield* db
      .select({ id: orders.id })
      .from(orders)
      .leftJoin(payments, eq(payments.orderId, orders.id))
      .where(and(awaitingPrepay, lte(orders.createdAt, cutoff)))
      .groupBy(orders.id)
      .having(nothingPaid)
      .orderBy(asc(orders.createdAt))
      .limit(50);

    yield* Effect.forEach(
      expired,
      (order) =>
        checkQPayInvoices(order.id).pipe(
          Effect.andThen(cancelIfUnpaid(order.id)),
          Effect.catchTags({
            OrderNotFound: () => Effect.void,
            QPayUnavailable: () =>
              Effect.logWarning("auto-cancel waits for a qpay check", { orderId: order.id }),
            WrongOrderStatus: () => Effect.void,
          }),
        ),
      { concurrency: 4, discard: true },
    );
  },
  dieOnDatabaseError,
);
