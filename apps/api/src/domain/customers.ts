import { CustomerIdNotFound, CustomerNotFound } from "@amerik/contracts";
import type { CustomerId, CustomerListInput } from "@amerik/contracts";
import {
  Database,
  dieOnDatabaseError,
  getCustomerQuery,
  listCustomersQuery,
  schema,
} from "@amerik/db";
import { count, desc, eq } from "drizzle-orm";
import * as Effect from "effect/Effect";

const { customers, orders } = schema;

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
  return yield* listCustomersQuery(input);
});

export const getCustomer = Effect.fn("getCustomer")(function* getCustomer(customerId: CustomerId) {
  const db = yield* Database;
  const selected = yield* getCustomerQuery(customerId);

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

  return { ...customer, orders: customerOrders };
});
