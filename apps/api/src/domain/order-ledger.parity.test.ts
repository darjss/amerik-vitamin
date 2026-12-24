import * as Predicate from "effect/Predicate";
import { BrandId, CategoryId, newId, ProductId } from "@amerik/contracts";
import { emptyLedgerState, LedgerCommand, orderPaidTotal, reduceOrderLedger } from "@amerik/core";
import { Database, schema } from "@amerik/db";
import { eq, inArray } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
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

const sequence = fc.record({
  terms: fc.constantFrom("cod", "prepay"),
  quantity: fc.integer({ min: 1, max: 4 }),
  edits: fc.array(fc.integer({ min: 1, max: 5 }), { maxLength: 3 }),
  outcome: fc.constantFrom("cancel", "pack-cancel", "ship", "edit-cancel", "late-payment"),
  partial: fc.integer({ min: 1, max: 999 }),
});

describe("real order ledger parity on Postgres", () => {
  it("matches the reducer after each action in 50 generated sequences", async () => {
    await Effect.runPromise(
      Effect.gen(function* parity() {
        const db = yield* Database;
        const [config] = yield* db.select().from(storeConfig);
        const brandId = yield* newId(BrandId);
        const categoryId = yield* newId(CategoryId);
        const productId = yield* newId(ProductId);
        const createdAt = DateTime.toDateUtc(yield* DateTime.now);
        const nowMs = createdAt.getTime();
        const unitPrice = 25000;
        const deliveryFee = config.deliveryFee;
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
          price: unitPrice,
          stock: 300,
          createdAt,
        });
        let state = emptyLedgerState(new Map([[productId, 300]]));

        for (const sample of fc.sample(sequence, { numRuns: 50, seed: 707 })) {
          const { terms, quantity, edits, outcome, partial } = sample;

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
          yield* db
            .update(orders)
            .set({ adMatch: { ipAddress: "203.0.113.7", userAgent: "parity" } })
            .where(eq(orders.id, orderId));
          const expectedMoves: Array<{ change: number; reason: string }> = [];

          const step = (command: LedgerCommand) => {
            const next = reduceOrderLedger(state, command, config);
            expect(next.ok).toBe(true);
            state = next.ok ? next.state : state;
            const events = next.ok ? next.events : [];
            expectedMoves.push(
              ...events.flatMap((event) =>
                Predicate.isTagged(event, "StockMoved")
                  ? [{ change: event.delta, reason: event.reason }]
                  : [],
              ),
            );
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

            const expected = state.orders.get(orderId);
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
              status: expected?.status,
              terms,
              total: expected?.total,
              deliveryFee,
              lines: expected?.lines,
              stockDeducted: expected?.stockDeducted,
              cancelled: expected?.status === "cancelled",
              stock: state.stock.get(productId),
              moves: expectedMoves,
              paid: orderPaidTotal(state, orderId),
              messages: [
                ...(expected?.capiEmitted && expected.status !== "cancelled"
                  ? ["capi_purchase"]
                  : []),
                ...(expected?.capiEmitted ? ["order_paid"] : []),
              ],
            });
            expect(
              money
                .map(({ id, amount, method, providerRef }) => ({ id, amount, method, providerRef }))
                .toSorted((x, y) => x.id.localeCompare(y.id)),
            ).toEqual(
              state.payments
                .filter((p) => p.orderId === orderId)
                .map(({ id, amount, method, providerRef }) => ({ id, amount, method, providerRef }))
                .toSorted((x, y) => x.id.localeCompare(y.id)),
            );
          });

          step(
            LedgerCommand.PlaceOrder({
              id: orderId,
              number,
              terms,
              source: "phone",
              fulfillment: "courier",
              lines: [{ productId, quantity, unitPrice }],
              deliveryFee,
              nowMs,
            }),
          );
          yield* verify;

          const actions = Match.value(outcome).pipe(
            Match.when("cancel", () => ["cancel"]),
            Match.when("late-payment", () => ["cancel", "pay"]),
            Match.when("edit-cancel", () => ["edit", "cancel"]),
            Match.when("pack-cancel", () => ["prepare", "ready", "edit", "cancel"]),
            Match.when("ship", () => [
              "edit",
              "prepare",
              "ready",
              "ship",
              ...(terms === "cod" ? ["collect"] : []),
            ]),
            Match.exhaustive,
          );

          for (const action of actions) {
            const balance =
              (state.orders.get(orderId)?.total ?? 0) - orderPaidTotal(state, orderId);

            yield* Match.value(action).pipe(
              Match.when("edit", () =>
                Effect.gen(function* edit() {
                  for (const count of edits) {
                    const lines = [{ productId, quantity: count, unitPrice }];
                    yield* editOrder(
                      { orderId, deliveryFee, lines: [{ productId, quantity: count }] },
                      "mom",
                    );
                    step(LedgerCommand.EditOrder({ orderId, deliveryFee, lines, nowMs }));
                    yield* verify;
                  }
                }),
              ),
              Match.whenOr("prepare", "pay", () =>
                Effect.gen(function* pay() {
                  for (const amount of terms === "prepay" || action === "pay"
                    ? [partial, balance - partial]
                    : [partial]) {
                    const { paymentId } = yield* recordPayment(
                      { orderId, amount, method: "cash" },
                      "mom",
                    );

                    step(
                      LedgerCommand.RecordPayment({
                        id: paymentId,
                        orderId,
                        amount,
                        method: "cash",
                        providerRef: null,
                        nowMs,
                      }),
                    );
                    yield* verify;
                  }
                }),
              ),
              Match.when("ready", () =>
                Effect.gen(function* ready() {
                  yield* markOrderReadyToPack(orderId, "mom");
                  step(LedgerCommand.MarkReadyToPack({ orderId, nowMs }));
                }),
              ),
              Match.when("ship", () =>
                Effect.gen(function* ship() {
                  const [handoff] = yield* handoffToCourier([orderId], "mom");
                  expect(handoff.getMoney).toBe(balance);
                  step(
                    LedgerCommand.ShipOrder({
                      orderId,
                      provider: "local_courier",
                      getMoney: balance,
                      nowMs,
                    }),
                  );
                }),
              ),
              Match.when("collect", () =>
                Effect.gen(function* collect() {
                  const { paymentId } = yield* collectCourierCash(
                    { orderId, amount: balance },
                    "mom",
                  );

                  step(
                    LedgerCommand.RecordPayment({
                      id: paymentId,
                      orderId,
                      amount: balance,
                      method: "cash",
                      providerRef: null,
                      nowMs,
                    }),
                  );
                  step(LedgerCommand.DeliverOrder({ orderId, nowMs }));
                }),
              ),
              Match.when("cancel", () =>
                Effect.gen(function* cancel() {
                  yield* cancelOrder(orderId, "mom");
                  step(LedgerCommand.CancelOrder({ orderId, nowMs }));
                }),
              ),
              Match.orElse(() => Effect.die("Unexpected command")),
            );
            yield* verify;
          }
        }
      }).pipe(Effect.provide(testDatabase)),
    );
  }, 60000);
});
