import { CustomerIdNotFound, CustomerNotFound } from "@amerik/contracts";
import type { CustomerId, CustomerListInput } from "@amerik/contracts";
import { Database, dieOnDatabaseError, schema } from "@amerik/db";
import { and, count, desc, eq, ilike, max, ne, or, sum } from "drizzle-orm";
import * as Effect from "effect/Effect";

const { customers, orders } = schema;

const DEFAULT_CUSTOMER_LIMIT = 50;

export const findCustomer = Effect.fn("findCustomer")(function* findCustomer(phone: string) {
  const db = yield* Database;

  const [selectedCustomer] = yield* db
    .select({
      id: customers.id,
      phone: customers.phone,
      name: customers.name,
      address: customers.address,
      orders: count(orders.id),
    })
    .from(customers)
    .leftJoin(orders, eq(orders.customerId, customers.id))
    .where(eq(customers.phone, phone))
    .groupBy(customers.id)
    .pipe(dieOnDatabaseError);

  return yield* selectedCustomer === undefined
    ? Effect.fail(new CustomerNotFound({ phone }))
    : Effect.succeed(selectedCustomer);
});

export const listCustomers = Effect.fn("listCustomers")(function* listCustomers(
  input: CustomerListInput,
) {
  const db = yield* Database;
  const trimmed = (input.query ?? "").trim();
  const limit = input.limit ?? DEFAULT_CUSTOMER_LIMIT;
  const offset = input.offset ?? 0;

  const filter =
    trimmed.length === 0
      ? undefined
      : or(ilike(customers.phone, `%${trimmed}%`), ilike(customers.name, `%${trimmed}%`));

  const rows = yield* db
    .select({
      id: customers.id,
      phone: customers.phone,
      name: customers.name,
      address: customers.address,
      orderCount: count(orders.id),
      totalSpent: sum(orders.total).mapWith(Number),
      lastOrderAt: max(orders.createdAt),
    })
    .from(customers)
    .leftJoin(orders, and(eq(orders.customerId, customers.id), ne(orders.status, "cancelled")))
    .where(filter)
    .groupBy(customers.id)
    .orderBy(desc(max(orders.createdAt)), desc(customers.createdAt))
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

export const getCustomer = Effect.fn("getCustomer")(function* getCustomer(customerId: CustomerId) {
  const db = yield* Database;

  const [selected] = yield* db
    .select({
      id: customers.id,
      phone: customers.phone,
      name: customers.name,
      address: customers.address,
      orderCount: count(orders.id),
      totalSpent: sum(orders.total).mapWith(Number),
      lastOrderAt: max(orders.createdAt),
    })
    .from(customers)
    .leftJoin(orders, and(eq(orders.customerId, customers.id), ne(orders.status, "cancelled")))
    .where(eq(customers.id, customerId))
    .groupBy(customers.id)
    .pipe(dieOnDatabaseError);

  const customer = yield* selected === undefined
    ? Effect.fail(new CustomerIdNotFound({ customerId }))
    : Effect.succeed(selected);

  const customerOrders = yield* db
    .select({
      id: orders.id,
      number: orders.number,
      status: orders.status,
      total: orders.total,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .where(eq(orders.customerId, customerId))
    .orderBy(desc(orders.createdAt))
    .limit(50)
    .pipe(dieOnDatabaseError);

  return {
    id: customer.id,
    phone: customer.phone,
    name: customer.name,
    address: customer.address,
    orderCount: customer.orderCount,
    totalSpent: customer.totalSpent ?? 0,
    lastOrderAt: customer.lastOrderAt,
    orders: customerOrders,
  };
});
