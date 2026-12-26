import { newId, type OrderId, PaymentId } from "@amerik/contracts";
import { Database, schema } from "@amerik/db";
import { like } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import type { LegacyOrder, LegacyPayment } from "./legacy-sql.ts";

const { payments } = schema;

const SETTLED_REF = "legacy-settled:";

export const LegacyDecisions = Schema.Struct({
  deliveredBefore: Schema.DateFromString,
  paidBefore: Schema.DateFromString,
  cancelled: Schema.Array(Schema.Int),
  keepOpen: Schema.Array(Schema.Int),
  paid: Schema.Array(Schema.Struct({ legacyId: Schema.Int, amount: Schema.Int })),
});

type Decisions = typeof LegacyDecisions.Type;

type Order = typeof LegacyOrder.Type;

const isLeftPending = (order: Order, decisions: Decisions) =>
  order.legacyStatus === "pending" &&
  !decisions.cancelled.includes(order.legacyId) &&
  !decisions.keepOpen.includes(order.legacyId);

export const decideOrder = (order: Order, decisions: Decisions): Order => ({
  ...order,
  status:
    order.legacyStatus === "pending" && decisions.cancelled.includes(order.legacyId)
      ? "cancelled"
      : isLeftPending(order, decisions) && order.createdAt < decisions.deliveredBefore
        ? "delivered"
        : order.status,
});

export const settleDecidedOrders = Effect.fn("Ops.settleDecidedOrders")(
  function* settleDecidedOrders(input: {
    readonly orders: ReadonlyArray<Order>;
    readonly payments: ReadonlyArray<typeof LegacyPayment.Type>;
    readonly orderIds: ReadonlyMap<number | null, OrderId>;
    readonly decisions: Decisions;
    readonly actor: string;
  }) {
    const db = yield* Database;
    const { decisions } = input;
    const receipts = new Map(decisions.paid.map((row) => [row.legacyId, row.amount]));
    const paidByOrder = Map.groupBy(input.payments, (payment) => payment.orderLegacyId);

    const owed = input.orders.flatMap((order) => {
      const agreed =
        receipts.get(order.legacyId) ?? (order.createdAt < decisions.paidBefore ? order.total : 0);

      const recorded = (paidByOrder.get(order.legacyId) ?? []).reduce(
        (sum, payment) => sum + payment.amount,
        0,
      );

      return isLeftPending(order, decisions) && agreed > recorded
        ? [{ order, amount: agreed - recorded }]
        : [];
    });

    const rows = yield* Effect.forEach(owed, ({ order, amount }) =>
      Effect.gen(function* prepareSettlement() {
        const orderId = yield* Effect.fromNullishOr(input.orderIds.get(order.legacyId)).pipe(
          Effect.orDie,
        );

        return {
          id: yield* newId(PaymentId),
          orderId,
          amount,
          method: "transfer" as const,
          providerRef: `${SETTLED_REF}${order.legacyId}`,
          actor: input.actor,
          createdAt: order.createdAt,
        };
      }),
    );

    yield* db.delete(payments).where(like(payments.providerRef, `${SETTLED_REF}%`));
    yield* rows.length === 0 ? Effect.void : db.insert(payments).values(rows);

    return { settled: rows.length, amount: rows.reduce((sum, row) => sum + row.amount, 0) };
  },
);
