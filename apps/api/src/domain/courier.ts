import {
  DeliveryDispatchId,
  InvalidCourierCashAmount,
  newId,
  WrongOrderStatus,
  type OrderId,
  type CollectCourierCash,
} from "@amerik/contracts";
import { Database, notify, schema, transaction } from "@amerik/db";
import { and, eq } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { sha256Hex } from "../http/crypto";
import {
  deductOrderStockOnce,
  dispatchedText,
  ensureMutable,
  lockOrder,
  owed,
  recordPaymentInTx,
  requirePackingLines,
  setStatus,
} from "./orders";
import { tugrik } from "../providers/outbox";

const { customers, deliveryDispatches, payments } = schema;

export const handoffToCourier = Effect.fn("courier.handoff")(function* handoffToCourier(
  orderIds: ReadonlyArray<OrderId>,
  actor: string,
) {
  const db = yield* Database;
  const now = DateTime.toDateUtc(yield* DateTime.now);
  const locked = yield* Effect.forEach([...new Set(orderIds)].toSorted(), (id) => lockOrder(id));

  return yield* Effect.forEach(locked, (order) =>
    Effect.gen(function* handoff() {
      const orderId = order.id;

      const [customer] =
        order.customerId === null
          ? []
          : yield* db
              .select({ phone: customers.phone })
              .from(customers)
              .where(eq(customers.id, order.customerId));

      const phone = customer?.phone ?? "";
      const address = order.address ?? "";

      const fingerprint = yield* sha256Hex(
        `${orderId}|${address.trim()}|${phone.trim()}|local_courier`,
      );

      const [existing] = yield* db
        .select()
        .from(deliveryDispatches)
        .where(
          and(
            eq(deliveryDispatches.orderId, orderId),
            eq(deliveryDispatches.fingerprint, fingerprint),
          ),
        );

      return yield* Option.match(Option.fromNullishOr(existing), {
        onSome: (dispatch) =>
          Effect.succeed({
            orderId,
            dispatchId: dispatch.id,
            getMoney: dispatch.getMoney,
            idempotent: true,
          }),
        onNone: () =>
          Effect.gen(function* ship() {
            yield* ensureMutable(order);
            yield* Effect.fail(new WrongOrderStatus({ orderId, status: order.status })).pipe(
              Effect.when(Effect.succeed(order.status === "new" && order.terms !== "cod")),
            );
            yield* requirePackingLines(orderId);
            yield* deductOrderStockOnce(order, actor);
            const getMoney = Math.max(0, yield* owed(order));
            const dispatchId = yield* newId(DeliveryDispatchId);
            yield* db.insert(deliveryDispatches).values({
              id: dispatchId,
              orderId,
              provider: "local_courier",
              fingerprint,
              zone: order.deliveryZone,
              getMoney,
              status: "dispatched",
              payload: { orderNumber: order.number, address, phone, getMoney, note: order.notes },
              createdAt: now,
              dispatchedAt: now,
            });
            yield* setStatus(orderId, "shipped", actor);
            yield* notify(
              "order_dispatched",
              getMoney > 0
                ? `${dispatchedText(order.number)} Kuriert tuluh dun: ${tugrik(getMoney)}.`
                : dispatchedText(order.number),
              {
                idempotencyKey: `order_dispatched:${orderId}:${fingerprint}`,
                payload: {
                  orderId,
                  orderNumber: order.number,
                  phone: phone === "" ? null : phone,
                  provider: "local_courier",
                  getMoney,
                },
              },
            );

            return { orderId, dispatchId, getMoney, idempotent: false };
          }),
      });
    }),
  );
}, transaction);

export const collectCourierCash = Effect.fn("courier.collectCash")(function* collectCourierCash(
  input: CollectCourierCash,
  actor: string,
) {
  const db = yield* Database;
  const { orderId, amount, providerRef } = input;
  yield* Effect.fail(new InvalidCourierCashAmount({ orderId, amount })).pipe(
    Effect.when(Effect.succeed(!Number.isInteger(amount) || amount <= 0)),
  );
  const order = yield* lockOrder(orderId);

  const [dispatch] = yield* db
    .select()
    .from(deliveryDispatches)
    .where(
      and(
        eq(deliveryDispatches.orderId, orderId),
        eq(deliveryDispatches.provider, "local_courier"),
      ),
    )
    .for("update");

  const [replay] =
    providerRef === undefined
      ? []
      : yield* db
          .select({ id: payments.id })
          .from(payments)
          .where(
            and(
              eq(payments.providerRef, providerRef),
              eq(payments.orderId, orderId),
              eq(payments.method, "cash"),
            ),
          );

  yield* Effect.fail(new WrongOrderStatus({ orderId, status: order.status })).pipe(
    Effect.when(
      Effect.succeed(
        dispatch === undefined || (order.status !== "shipped" && replay === undefined),
      ),
    ),
  );
  const payment = yield* recordPaymentInTx(order, { amount, providerRef, method: "cash" }, actor);
  const balance = order.total - payment.paid;
  const delivered = balance <= 0 && order.status === "shipped";
  yield* Effect.gen(function* deliver() {
    yield* db
      .update(deliveryDispatches)
      .set({ status: "delivered", deliveredAt: DateTime.toDateUtc(yield* DateTime.now) })
      .where(eq(deliveryDispatches.id, dispatch.id));
    yield* setStatus(orderId, "delivered", actor);
  }).pipe(Effect.when(Effect.succeed(delivered)));

  const status: typeof order.status = delivered ? "delivered" : order.status;

  return { ...payment, status, balance };
}, transaction);
