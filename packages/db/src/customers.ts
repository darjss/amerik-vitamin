import { CustomerId, newId } from "@amerik/contracts";
import type { CustomerListInput } from "@amerik/contracts";
import { and, asc, count, desc, eq, ilike, max, ne, or, sql, sum } from "drizzle-orm";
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

const orderPaymentsSubquery = (db: typeof Database.Service) =>
  db
    .select({
      orderId: payments.orderId,
      paid: sum(payments.amount).mapWith(Number).as("paid"),
    })
    .from(payments)
    .groupBy(payments.orderId)
    .as("order_payments");

export const listCustomersQuery = Effect.fn("listCustomersQuery")(function* listCustomersQuery(
  input: CustomerListInput,
) {
  const db = yield* Database;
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

  const filter = conditions.length > 0 ? or(...conditions) : undefined;
  const orderPayments = orderPaymentsSubquery(db);

  const rows = yield* db
    .select({
      id: customers.id,
      phone: customers.phone,
      name: customers.name,
      address: customers.address,
      orderCount: count(orders.id),
      totalSpent: sum(orderPayments.paid).mapWith(Number),
      lastOrderAt: max(orders.createdAt),
    })
    .from(customers)
    .leftJoin(orders, and(eq(orders.customerId, customers.id), ne(orders.status, "cancelled")))
    .leftJoin(orderPayments, eq(orderPayments.orderId, orders.id))
    .where(filter)
    .groupBy(customers.id)
    .orderBy(
      sql`${max(orders.createdAt)} DESC NULLS LAST`,
      desc(customers.createdAt),
      asc(customers.id),
    )
    .limit(limit)
    .offset(offset)
    .pipe(dieOnDatabaseError);

  return rows.map((row) => ({
    id: row.id,
    phone: row.phone,
    name: row.name,
    address: row.address,
    orderCount: row.orderCount,
    totalSpent: row.totalSpent ?? 0,
    lastOrderAt: row.lastOrderAt,
  }));
});

export const getCustomerQuery = Effect.fn("getCustomerQuery")(function* getCustomerQuery(
  customerId: CustomerId,
) {
  const db = yield* Database;
  const orderPayments = orderPaymentsSubquery(db);

  const [selected] = yield* db
    .select({
      id: customers.id,
      phone: customers.phone,
      name: customers.name,
      address: customers.address,
      orderCount: count(orders.id),
      totalSpent: sum(orderPayments.paid).mapWith(Number),
      lastOrderAt: max(orders.createdAt),
    })
    .from(customers)
    .leftJoin(orders, and(eq(orders.customerId, customers.id), ne(orders.status, "cancelled")))
    .leftJoin(orderPayments, eq(orderPayments.orderId, orders.id))
    .where(eq(customers.id, customerId))
    .groupBy(customers.id)
    .pipe(dieOnDatabaseError);

  return selected === undefined
    ? undefined
    : {
        id: selected.id,
        phone: selected.phone,
        name: selected.name,
        address: selected.address,
        orderCount: selected.orderCount,
        totalSpent: selected.totalSpent ?? 0,
        lastOrderAt: selected.lastOrderAt,
      };
});
