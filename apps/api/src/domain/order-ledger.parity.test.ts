import {
  BrandId,
  CategoryId,
  newId,
  type OrderStatus,
  type PaymentId,
  type PaymentTerms,
  ProductId,
} from "@amerik/contracts";
import { Database, schema } from "@amerik/db";
import { eq, inArray } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";
import { testDatabase } from "@amerik/db/testing";
import { collectCourierCash, handoffToCourier } from "./courier.ts";
import { cancelOrder, editOrder, placeOrder, recordPayment } from "./orders.ts";
import { markOrderReadyToPack } from "./packing.ts";

const {
  brands,
  categories,
  products,
  orders,
  orderLines,
  payments,
  stockMoves,
  outbox,
  storeConfig,
} = schema;

const UNIT_PRICE = 25000;

type Expected = {
  readonly terms: PaymentTerms;
  readonly status: OrderStatus;
  readonly quantity: number;
  readonly deliveryFee: number;
  readonly payments: ReadonlyArray<{ readonly id: PaymentId; readonly amount: number }>;
  readonly moves: ReadonlyArray<{ readonly change: number; readonly reason: string }>;
  readonly announced: boolean;
};

const totalOf = (order: Expected) => order.quantity * UNIT_PRICE + order.deliveryFee;

const paidOf = (order: Expected) => order.payments.reduce((sum, { amount }) => sum + amount, 0);

const balanceOf = (order: Expected) => totalOf(order) - paidOf(order);

const bottlesTaken = (order: Expected) => order.moves.reduce((sum, { change }) => sum - change, 0);

const takeBottles = (order: Expected, wanted: number, reason: string): Expected => {
  const change = bottlesTaken(order) - wanted;

  return change === 0 ? order : { ...order, moves: [...order.moves, { change, reason }] };
};

const sell = (order: Expected, status: OrderStatus): Expected => ({
  ...takeBottles(order, order.quantity, "sale"),
  status,
});

const pay = (order: Expected, id: PaymentId, amount: number): Expected => {
  const paid = { ...order, payments: [...order.payments, { id, amount }] };
  const settled = paid.status !== "cancelled" && balanceOf(paid) <= 0;

  const sold =
    settled && paid.terms === "prepay" && paid.status === "new" ? sell(paid, "paid") : paid;

  return { ...sold, announced: paid.announced || settled };
};

const edit = (order: Expected, quantity: number): Expected => ({
  ...(bottlesTaken(order) > 0 ? takeBottles(order, quantity, "edit") : order),
  status:
    order.status === "ready_to_pack" && order.quantity !== quantity
      ? order.terms === "cod"
        ? "new"
        : "paid"
      : order.status,
  quantity,
});

const cancel = (order: Expected): Expected => ({
  ...takeBottles(order, 0, "cancel"),
  status: "cancelled",
});

const sequence = fc.record({
  terms: fc.constantFrom("cod", "prepay"),
  quantity: fc.integer({ min: 1, max: 4 }),
  edits: fc.array(fc.integer({ min: 1, max: 5 }), { maxLength: 3 }),
  actions: fc.constantFrom(
    ["cancel"] as const,
    ["prepare", "ready", "edit", "cancel"] as const,
    ["prepare", "ready", "edit", "ready", "ship", "collect"] as const,
    ["edit", "prepare", "ready", "ship", "collect"] as const,
    ["edit", "cancel"] as const,
    ["cancel", "settle"] as const,
  ),
  partial: fc.integer({ min: 1, max: 999 }),
});

describe("real order ledger parity on Postgres", () => {
  it("matches the expected ledger after each action in 50 generated sequences", async () => {
    await Effect.runPromise(
      Effect.gen(function* parity() {
        const db = yield* Database;
        const [config] = yield* db.select().from(storeConfig);
        const brandId = yield* newId(BrandId);
        const categoryId = yield* newId(CategoryId);
        const productId = yield* newId(ProductId);
        const createdAt = DateTime.toDateUtc(yield* DateTime.now);
        const { deliveryFee } = config;
        yield* db.insert(brands).values({ id: brandId, name: "Parity", slug: "parity", createdAt });
        yield* db
          .insert(categories)
          .values({ id: categoryId, name: "Parity", slug: "parity", position: 1, createdAt });
        yield* db.insert(products).values({
          id: productId,
          brandId,
          categoryId,
          line: "D3",
          name: "D3",
          nameMn: "Д3",
          slug: "parity",
          form: "softgel",
          count: 90,
          price: UNIT_PRICE,
          stock: 300,
          createdAt,
        });
        let stock = 300;

        for (const sample of fc.sample(sequence, { numRuns: 50, seed: 707 })) {
          const { terms, quantity, edits, actions, partial } = sample;

          const placed = yield* placeOrder(
            {
              source: "phone",
              terms,
              fulfillment: "courier",
              deliveryFee,
              lines: [{ productId, quantity }],
            },
            "mom",
          );

          const { orderId, number } = placed;

          let expected: Expected = {
            terms,
            status: "new",
            quantity,
            deliveryFee,
            payments: [],
            moves: [],
            announced: false,
          };

          const verify = Effect.gen(function* compare() {
            const [order] = yield* db.select().from(orders).where(eq(orders.id, orderId));
            const [product] = yield* db.select().from(products).where(eq(products.id, productId));

            const lines = yield* db
              .select({
                productId: orderLines.productId,
                quantity: orderLines.quantity,
                unitPrice: orderLines.unitPrice,
              })
              .from(orderLines)
              .where(eq(orderLines.orderId, orderId));

            const money = yield* db.select().from(payments).where(eq(payments.orderId, orderId));

            const moves = yield* db
              .select({ change: stockMoves.change, reason: stockMoves.reason })
              .from(stockMoves)
              .where(eq(stockMoves.orderId, orderId))
              .orderBy(stockMoves.createdAt, stockMoves.id);

            const messages = yield* db
              .select()
              .from(outbox)
              .where(
                inArray(outbox.idempotencyKey, [
                  `capi_purchase:${orderId}`,
                  `order_paid:${orderId}`,
                ]),
              );

            expect({
              id: order.id,
              number: order.number,
              status: order.status,
              terms: order.terms,
              total: order.total,
              deliveryFee: order.deliveryFee,
              lines,
              stockDeducted: order.stockDeductedAt !== null,
              cancelled: order.cancelledAt !== null,
              stock: product.stock,
              moves,
              paid: money.reduce((sum, p) => sum + p.amount, 0),
              messages: messages.map((row) => row.kind).toSorted(),
            }).toEqual({
              id: orderId,
              number,
              status: expected.status,
              terms,
              total: totalOf(expected),
              deliveryFee,
              lines: [{ productId, quantity: expected.quantity, unitPrice: UNIT_PRICE }],
              stockDeducted: bottlesTaken(expected) > 0,
              cancelled: expected.status === "cancelled",
              stock: stock - bottlesTaken(expected),
              moves: expected.moves,
              paid: paidOf(expected),
              messages: expected.announced ? ["capi_purchase", "order_paid"] : [],
            });
            expect(
              money
                .map(({ id, amount, method, providerRef }) => ({ id, amount, method, providerRef }))
                .toSorted((x, y) => x.id.localeCompare(y.id)),
            ).toEqual(
              expected.payments
                .map((payment) => ({ ...payment, method: "cash", providerRef: null }))
                .toSorted((x, y) => x.id.localeCompare(y.id)),
            );
          });

          const payAndVerify = (amount: number) =>
            Effect.gen(function* recordCash() {
              const { paymentId } = yield* recordPayment(
                { orderId, amount, method: "cash" },
                "mom",
              );

              expected = pay(expected, paymentId, amount);
              yield* verify;
            });

          const payInFull = Effect.gen(function* payInFull() {
            yield* payAndVerify(partial);
            yield* payAndVerify(balanceOf(expected));
          });

          const perform = {
            edit: Effect.forEach(edits, (count) =>
              Effect.gen(function* editLines() {
                yield* editOrder(
                  { orderId, deliveryFee, lines: [{ productId, quantity: count }] },
                  "mom",
                );
                expected = edit(expected, count);
                yield* verify;
              }),
            ),
            prepare: terms === "prepay" ? payInFull : payAndVerify(partial),
            settle: payInFull,
            ready: Effect.gen(function* ready() {
              yield* markOrderReadyToPack(orderId, "mom");
              expected = sell(expected, "ready_to_pack");
            }),
            ship: Effect.gen(function* ship() {
              const [handoff] = yield* handoffToCourier([orderId], "mom");
              expect(handoff.getMoney).toBe(Math.max(0, balanceOf(expected)));
              expected = sell(expected, "shipped");
            }),
            collect: Effect.gen(function* collect() {
              const amount = balanceOf(expected);
              const { paymentId } = yield* collectCourierCash({ orderId, amount }, "mom");
              expected = { ...pay(expected, paymentId, amount), status: "delivered" };
            }).pipe(Effect.when(Effect.succeed(terms === "cod"))),
            cancel: Effect.gen(function* cancelPlaced() {
              yield* cancelOrder(orderId, "mom");
              expected = cancel(expected);
            }),
          };

          yield* verify;

          for (const action of actions) {
            yield* perform[action];
            yield* verify;
          }

          stock -= bottlesTaken(expected);
        }
      }).pipe(Effect.provide(testDatabase)),
    );
  }, 60000);
});
