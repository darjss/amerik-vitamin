import { and, eq, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";

import { orderEvents, orders, payments } from "./schema.ts";

export const AUTO_CANCEL_ACTOR = "system:auto-cancel";

export const toShip = or(
  inArray(orders.status, ["paid", "ready_to_pack"]),
  and(eq(orders.status, "new"), eq(orders.terms, "cod")),
);

const autoCancelled = and(
  eq(orders.status, "cancelled"),
  sql`(select ${orderEvents.actor} from ${orderEvents} where ${orderEvents.orderId} = ${orders.id} and ${orderEvents.type} = 'cancelled' order by ${orderEvents.createdAt} desc, ${orderEvents.id} desc limit 1) = ${AUTO_CANCEL_ACTOR}`,
);

const open = and(
  ne(orders.status, "cancelled"),
  or(isNull(orders.legacyId), inArray(orders.status, ["new", "paid", "ready_to_pack"])),
);

export const owing = (autoCancelledSince: Date) =>
  and(
    or(open, and(autoCancelled, gte(orders.cancelledAt, autoCancelledSince))),
    sql`${orders.total} > coalesce((select sum(${payments.amount}) from ${payments} where ${payments.orderId} = ${orders.id}), 0)`,
  );
