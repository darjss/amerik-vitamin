import { khanCandidates, type StoreConfig } from "@amerik/core";
import { Database, schema } from "@amerik/db";
import { and, eq, gte, isNull, lte, ne } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { loadStoreConfig } from "./store";

const { orders, customers, khanBankCredits } = schema;

export const matchesAccount = (account: string, configured: string) => {
  const digits = account.replace(/\D/gu, "");
  const expected = configured.replace(/\D/gu, "");

  return (
    digits.length >= 4 &&
    expected.length >= 4 &&
    (digits.endsWith(expected) || expected.endsWith(digits))
  );
};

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
      createdAt: orders.createdAt,
    })
    .from(orders)
    .leftJoin(customers, eq(orders.customerId, customers.id))
    .where(
      and(
        ne(orders.status, "cancelled"),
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

  const matches = khanCandidates(
    rows.map((row) => ({ ...row, createdAtMs: row.createdAt.getTime(), cancelled: false })),
    { description: credit.description, happenedAtMs: credit.happenedAt.getTime() },
    config,
  );

  return matches.length === 1 ? matches[0].id : undefined;
});

export const findManualCredit = Effect.fn("khan.findManualCredit")(function* findManualCredit(
  order: typeof orders.$inferSelect,
  amount: number,
) {
  const db = yield* Database;
  const config = yield* loadStoreConfig();
  const created = DateTime.makeUnsafe(order.createdAt);

  const credits = yield* db
    .select()
    .from(khanBankCredits)
    .where(
      and(
        isNull(khanBankCredits.paymentId),
        eq(khanBankCredits.amount, amount),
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

  const matches = yield* Effect.filter(
    credits.filter((credit) => matchesAccount(credit.account, config.khanAccount)),
    (credit) => creditTarget(credit, config).pipe(Effect.map((id) => id === order.id)),
  );

  return matches.length === 1 ? matches[0] : undefined;
});
