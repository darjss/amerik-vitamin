import { CustomerId, newId } from "@amerik/contracts";
import type { CustomerListInput } from "@amerik/contracts";
import { and, asc, count, desc, eq, ilike, max, ne, or, sql, sum } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { Database, dieOnDatabaseError } from "./database.ts";
import { customers, orders, payments } from "./schema.ts";

const DEFAULT_CUSTOMER_LIMIT = 50;

export const customerByPhone = Effect.fn("customerByPhone")(function* customerByPhone(customer: {
  readonly phone: string;
  readonly name?: string;
  readonly address?: string;
}) {
  const db = yield* Database;

  const [selectedRow] = yield* db
    .insert(customers)
    .values({
      ...customer,
      id: yield* newId(CustomerId),
      createdAt: DateTime.toDateUtc(yield* DateTime.now),
    })
    .onConflictDoUpdate({
      target: customers.phone,
      set: {
        name: sql`coalesce(${customers.name}, excluded.name)`,
        address: sql`coalesce(excluded.address, ${customers.address})`,
      },
    })
    .returning({ id: customers.id });

  const row = yield* selectedRow === undefined
    ? Effect.die("customerByPhone: the upsert returned no row")
    : Effect.succeed(selectedRow);

  return row.id;
});

const customersWithTotals = Effect.fn("customersWithTotals")(function* customersWithTotals(
  filter: SQL | undefined,
) {
  const db = yield* Database;

  const orderPayments = db
    .select({
      orderId: payments.orderId,
      paid: sum(payments.amount).mapWith(Number).as("paid"),
    })
    .from(payments)
    .groupBy(payments.orderId)
    .as("order_payments");

  return db
    .select({
      id: customers.id,
      phone: customers.phone,
      name: customers.name,
      address: customers.address,
      orderCount: count(orders.id),
      totalSpent: sql`coalesce(${sum(orderPayments.paid)}, 0)`.mapWith(Number),
      lastOrderAt: max(orders.createdAt),
    })
    .from(customers)
    .leftJoin(orders, and(eq(orders.customerId, customers.id), ne(orders.status, "cancelled")))
    .leftJoin(orderPayments, eq(orderPayments.orderId, orders.id))
    .where(filter)
    .groupBy(customers.id);
});

export const listCustomersQuery = Effect.fn("listCustomersQuery")(function* listCustomersQuery(
  input: CustomerListInput,
) {
  const trimmed = (input.query ?? "").trim();
  const digits = trimmed.replaceAll(/\D/gu, "");
  const limit = input.limit ?? DEFAULT_CUSTOMER_LIMIT;
  const offset = input.offset ?? 0;

  const conditions = [
    ...(digits.length > 0 ? [ilike(customers.phone, `%${digits}%`)] : []),
    ...(trimmed.length > 0
      ? [ilike(customers.name, `%${trimmed}%`), ilike(customers.address, `%${trimmed}%`)]
      : []),
  ];

  const query = yield* customersWithTotals(conditions.length > 0 ? or(...conditions) : undefined);

  return yield* query
    .orderBy(
      sql`${max(orders.createdAt)} DESC NULLS LAST`,
      desc(customers.createdAt),
      asc(customers.id),
    )
    .limit(limit)
    .offset(offset)
    .pipe(dieOnDatabaseError);
});

export const getCustomerQuery = Effect.fn("getCustomerQuery")(function* getCustomerQuery(
  customerId: CustomerId,
) {
  const query = yield* customersWithTotals(eq(customers.id, customerId));
  const [customer] = yield* query.pipe(dieOnDatabaseError);

  return customer;
});
