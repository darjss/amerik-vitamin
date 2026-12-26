import { and, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";

import { orders, payments } from "./schema.ts";

export const toShip = or(
  inArray(orders.status, ["paid", "ready_to_pack"]),
  and(eq(orders.status, "new"), eq(orders.terms, "cod")),
);

export const owing = and(
  ne(orders.status, "cancelled"),
  or(isNull(orders.legacyId), inArray(orders.status, ["new", "paid", "ready_to_pack"])),
  sql`${orders.total} > coalesce((select sum(${payments.amount}) from ${payments} where ${payments.orderId} = ${orders.id}), 0)`,
);
