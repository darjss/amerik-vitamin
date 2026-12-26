import { khanCandidates, type StoreConfig } from "@amerik/core";
import type { OrderId } from "@amerik/contracts";
import { Database, schema } from "@amerik/db";
import { and, eq, gte, isNull, like, lte } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { loadStoreConfig } from "./store";

const { orders, customers, khanBankCredits, payments } = schema;

export const matchesAccount = (last4: string, configured: string) =>
  /^\d{4}$/u.test(last4) && configured.replace(/\D/gu, "").endsWith(last4);

const fitsOrder = Effect.fn("khan.fitsOrder")(function* fitsOrder(
  order: Pick<typeof orders.$inferSelect, "id" | "total">,
  amount: number,
) {
  const db = yield* Database;

  const recorded = yield* db
    .select({
      amount: payments.amount,
      method: payments.method,
      providerRef: payments.providerRef,
    })
    .from(payments)
    .where(eq(payments.orderId, order.id));

  const paid = recorded.reduce((total, payment) => total + payment.amount, 0);

  return (
    order.total - paid === amount ||
    recorded.some(
      (payment) =>
        payment.method === "transfer" && payment.providerRef === null && payment.amount === amount,
    )
  );
});

export const creditTarget = Effect.fn("khan.creditTarget")(function* creditTarget(
  credit: typeof khanBankCredits.$inferSelect,
  config: StoreConfig,
) {
  const db = yield* Database;
  const happened = DateTime.makeUnsafe(credit.happenedAt);

  const rows = yield* db
    .select({
      id: orders.id,
      number: orders.number,
      phone: customers.phone,
      status: orders.status,
      total: orders.total,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .leftJoin(customers, eq(orders.customerId, customers.id))
    .where(
      and(
        gte(
          orders.createdAt,
          DateTime.toDateUtc(DateTime.subtract(happened, { days: config.smsWindowBeforeDays })),
        ),
        lte(
          orders.createdAt,
          DateTime.toDateUtc(DateTime.add(happened, { minutes: config.smsWindowAfterMinutes })),
        ),
      ),
    );

  const fitting = yield* Effect.filter(
    khanCandidates(rows, credit, config).filter((order) => order.status !== "cancelled"),
    (order) => fitsOrder(order, credit.amount),
  );

  return fitting.length === 1 ? fitting[0].id : undefined;
});

export const waitingCredits = Effect.fn("khan.waitingCredits")(function* waitingCredits(
  order: typeof orders.$inferSelect,
) {
  const db = yield* Database;
  const config = yield* loadStoreConfig();
  const created = DateTime.makeUnsafe(order.createdAt);

  const [customer] =
    order.customerId === null
      ? []
      : yield* db
          .select({ phone: customers.phone })
          .from(customers)
          .where(eq(customers.id, order.customerId));

  const credits = yield* db
    .select()
    .from(khanBankCredits)
    .where(
      and(
        isNull(khanBankCredits.paymentId),
        gte(
          khanBankCredits.happenedAt,
          DateTime.toDateUtc(DateTime.subtract(created, { minutes: config.smsWindowAfterMinutes })),
        ),
        lte(
          khanBankCredits.happenedAt,
          DateTime.toDateUtc(DateTime.add(created, { days: config.smsWindowBeforeDays })),
        ),
      ),
    )
    .orderBy(khanBankCredits.id)
    .for("update");

  const named = { ...order, phone: customer?.phone ?? null };

  return credits.filter(
    (credit) =>
      matchesAccount(credit.account, config.khanAccount) &&
      khanCandidates([named], credit, config).length > 0,
  );
});

export const findCreditedPayment = Effect.fn("khan.findCreditedPayment")(
  function* findCreditedPayment(orderId: OrderId, amount: number) {
    const db = yield* Database;

    return yield* db
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.orderId, orderId),
          eq(payments.method, "transfer"),
          eq(payments.amount, amount),
          like(payments.providerRef, "khan:%"),
        ),
      )
      .limit(1);
  },
);

export const findManualCredit = Effect.fn("khan.findManualCredit")(function* findManualCredit(
  order: typeof orders.$inferSelect,
  amount: number,
) {
  const matches = (yield* waitingCredits(order)).filter((credit) => credit.amount === amount);

  return matches.length === 1 ? matches[0] : undefined;
});
