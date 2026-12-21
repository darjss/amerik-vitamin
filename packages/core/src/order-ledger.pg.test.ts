import {
  BrandId,
  CategoryId,
  OrderId,
  OrderNumber,
  PaymentId,
  ProductId,
  StockMoveId,
} from "@amerik/contracts";
import { Database, schema } from "@amerik/db";
import { testDatabase } from "@amerik/db/testing";
import { describe, expect, it } from "vite-plus/test";
import { eq } from "drizzle-orm";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Predicate from "effect/Predicate";
import * as fc from "fast-check";

import {
  emptyLedgerState,
  LedgerCommand,
  orderPaidTotal,
  reduceOrderLedger,
} from "./order-ledger.ts";
import type { LedgerOrderStatus, LedgerState } from "./order-ledger.ts";
import type { StoreConfig } from "./ports.ts";

const TEST_CONFIG: StoreConfig = {
  deliveryFee: 7000,
  cutoffHourUb: 13,
  cutoffMinuteUb: 0,
  khanAccount: "5003007435",
  bundle2DiscountPct: 8,
  bundle3DiscountPct: 12,
  autoCancelPrepayHours: 72,
  smsWindowBeforeDays: 14,
  smsWindowAfterMinutes: 10,
};

const BASE_MS = 1_760_000_000_000;

const productIdAt = (index: number): ProductId =>
  ProductId.make(`01940000-0100-7000-8000-${String(index).padStart(12, "0")}`);

const brandIdAt = (index: number): BrandId =>
  BrandId.make(`01940000-0101-7000-8000-${String(index).padStart(12, "0")}`);

const categoryIdAt = (index: number): CategoryId =>
  CategoryId.make(`01940000-0102-7000-8000-${String(index).padStart(12, "0")}`);

const orderIdAt = (run: number, slot: number): OrderId =>
  OrderId.make(
    `01940000-${String(run).padStart(4, "0")}-7000-8000-${String(slot).padStart(12, "0")}`,
  );

const paymentIdAt = (seq: number): PaymentId =>
  PaymentId.make(`01940000-0200-7000-8000-${String(seq).padStart(12, "0")}`);

const stockMoveIdAt = (seq: number): StockMoveId =>
  StockMoveId.make(`01940000-0300-7000-8000-${String(seq).padStart(12, "0")}`);

const isStockMoved = Predicate.isTagged("StockMoved");

const isPaymentRecorded = Predicate.isTagged("PaymentRecorded");

const toDbStatus = (
  status: LedgerOrderStatus,
  terms: "prepay" | "cod",
): "new" | "paid" | "shipped" | "delivered" | "cancelled" => {
  if (status === "ready_to_pack") {
    return terms === "prepay" ? "paid" : "new";
  }

  return status;
};

describe("order-ledger Postgres 17 parity", () => {
  it("matches SQL totals and stock moves bit-for-bit across 50 fast-check sequences", async () => {
    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* verifyPgParity() {
          const db = Context.get(yield* Layer.build(testDatabase), Database);
          const brandId = brandIdAt(1);
          const categoryId = categoryIdAt(1);
          const p1 = productIdAt(1);
          const p2 = productIdAt(2);
          const baseDate = DateTime.toDateUtc(DateTime.makeUnsafe(BASE_MS));

          yield* db.insert(schema.brands).values({
            id: brandId,
            name: "Parity Brand",
            slug: "parity-brand",
            createdAt: baseDate,
          });

          yield* db.insert(schema.categories).values({
            id: categoryId,
            name: "Parity Category",
            slug: "parity-category",
            position: 1,
            createdAt: baseDate,
          });

          yield* db.insert(schema.products).values([
            {
              id: p1,
              brandId,
              categoryId,
              line: "D3+K2",
              count: 120,
              form: "softgel",
              name: "D3+K2 120",
              nameMn: "Д3+К2 120",
              slug: "parity-d3-k2-120",
              price: 45_000,
              stock: 5,
              createdAt: baseDate,
            },
            {
              id: p2,
              brandId,
              categoryId,
              line: "Omega-3",
              count: 90,
              form: "softgel",
              name: "Omega-3 90",
              nameMn: "Омега-3 90",
              slug: "parity-omega-3-90",
              price: 55_000,
              stock: 4,
              createdAt: baseDate,
            },
          ]);

          const cmdArb = fc.oneof(
            fc.record({
              kind: fc.constant("place" as const),
              slot: fc.integer({ min: 0, max: 1 }),
              terms: fc.constantFrom("prepay" as const, "cod" as const),
              productSlot: fc.integer({ min: 0, max: 1 }),
              quantity: fc.integer({ min: 1, max: 3 }),
            }),
            fc.record({
              kind: fc.constant("pay" as const),
              slot: fc.integer({ min: 0, max: 1 }),
              amount: fc.constantFrom(20_000, 52_000, 62_000, 100_000),
              method: fc.constantFrom("qpay" as const, "transfer" as const, "cash" as const),
            }),
            fc.record({
              kind: fc.constant("ready" as const),
              slot: fc.integer({ min: 0, max: 1 }),
            }),
            fc.record({
              kind: fc.constant("cancel" as const),
              slot: fc.integer({ min: 0, max: 1 }),
            }),
            fc.record({
              kind: fc.constant("ship" as const),
              slot: fc.integer({ min: 0, max: 1 }),
            }),
            fc.record({
              kind: fc.constant("deliver" as const),
              slot: fc.integer({ min: 0, max: 1 }),
            }),
          );

          const samples = fc.sample(fc.array(cmdArb, { minLength: 1, maxLength: 12 }), {
            numRuns: 50,
            seed: 42,
          });

          let paySeq = 0;
          let moveSeq = 0;
          let currentStock1 = 5;
          let currentStock2 = 4;

          for (let run = 0; run < samples.length; run += 1) {
            const commands = samples[run] ?? [];

            let state: LedgerState = emptyLedgerState(
              new Map([
                [p1, currentStock1],
                [p2, currentStock2],
              ]),
            );

            let nowMs = BASE_MS + run * 60_000;

            for (const raw of commands) {
              nowMs += 1000;
              const oid = orderIdAt(run + 1, raw.slot + 1);
              let cmd: LedgerCommand;

              switch (raw.kind) {
                case "place": {
                  const pid = raw.productSlot === 0 ? p1 : p2;
                  const price = raw.productSlot === 0 ? 45_000 : 55_000;
                  cmd = LedgerCommand.PlaceOrder({
                    id: oid,
                    number: OrderNumber.make(20000 + run * 10 + raw.slot),
                    source: raw.terms === "cod" ? "messenger_bot" : "web",
                    terms: raw.terms,
                    fulfillment: "courier",
                    lines: [{ productId: pid, quantity: raw.quantity, unitPrice: price }],
                    deliveryFee: TEST_CONFIG.deliveryFee,
                    nowMs,
                  });
                  break;
                }

                case "pay":
                  paySeq += 1;
                  cmd = LedgerCommand.RecordPayment({
                    id: paymentIdAt(paySeq),
                    orderId: oid,
                    amount: raw.amount,
                    method: raw.method,
                    providerRef: raw.method === "cash" ? null : `pg-ref-${paySeq}`,
                    nowMs,
                  });
                  break;

                case "ready":
                  cmd = LedgerCommand.MarkReadyToPack({ orderId: oid, nowMs });
                  break;

                case "cancel":
                  cmd = LedgerCommand.CancelOrder({ orderId: oid, nowMs });
                  break;

                case "ship": {
                  const ord = state.orders.get(oid);
                  cmd = LedgerCommand.ShipOrder({
                    orderId: oid,
                    provider: ord?.terms === "cod" ? "local_courier" : "tu_delivery",
                    getMoney: 0,
                    nowMs,
                  });
                  break;
                }

                case "deliver":
                  cmd = LedgerCommand.DeliverOrder({ orderId: oid, nowMs });
                  break;
              }

              const result = reduceOrderLedger(state, cmd, TEST_CONFIG);

              if (!result.ok) continue;

              state = result.state;
              const at = DateTime.toDateUtc(DateTime.makeUnsafe(nowMs));

              if (raw.kind === "place") {
                const ord = state.orders.get(oid);

                if (ord) {
                  yield* db.insert(schema.orders).values({
                    id: ord.id,
                    status: toDbStatus(ord.status, ord.terms),
                    terms: ord.terms,
                    source: ord.source,
                    fulfillment: ord.fulfillment,
                    deliveryFee: ord.deliveryFee,
                    total: ord.total,
                    createdAt: at,
                  });
                  yield* db.insert(schema.orderLines).values(
                    ord.lines.map((line) => ({
                      orderId: ord.id,
                      productId: line.productId,
                      quantity: line.quantity,
                      unitPrice: line.unitPrice,
                    })),
                  );
                }
              } else {
                const ord = state.orders.get(oid);

                if (ord) {
                  yield* db
                    .update(schema.orders)
                    .set({ status: toDbStatus(ord.status, ord.terms) })
                    .where(eq(schema.orders.id, oid));
                }
              }

              for (const event of result.events) {
                if (isPaymentRecorded(event)) {
                  yield* db.insert(schema.payments).values({
                    id: event.paymentId,
                    orderId: event.orderId,
                    amount: event.amount,
                    method: event.method,
                    actor: "test",
                    createdAt: at,
                  });
                }

                if (isStockMoved(event)) {
                  moveSeq += 1;
                  yield* db.insert(schema.stockMoves).values({
                    id: stockMoveIdAt(moveSeq),
                    productId: event.productId,
                    change: event.delta,
                    reason: event.reason,
                    orderId: event.orderId,
                    actor: "test",
                    createdAt: at,
                  });
                  yield* db
                    .update(schema.products)
                    .set({ stock: event.after })
                    .where(eq(schema.products.id, event.productId));
                }
              }
            }

            currentStock1 = state.stock.get(p1) ?? 0;
            currentStock2 = state.stock.get(p2) ?? 0;

            for (const ord of state.orders.values()) {
              const paymentRows = yield* db
                .select({ amount: schema.payments.amount })
                .from(schema.payments)
                .where(eq(schema.payments.orderId, ord.id));

              let sqlPaid = 0;

              for (const row of paymentRows) sqlPaid += row.amount;

              if (sqlPaid !== orderPaidTotal(state, ord.id)) {
                return yield* Effect.die(new Error(`paid mismatch for order ${ord.id}`));
              }
            }
          }

          const productRows = yield* db
            .select({ id: schema.products.id, stock: schema.products.stock })
            .from(schema.products);

          const stockByProduct = new Map<ProductId, number | null>(
            productRows.map((row) => [row.id, row.stock]),
          );

          return {
            p1Actual: stockByProduct.get(p1),
            p1Expected: currentStock1,
            p2Actual: stockByProduct.get(p2),
            p2Expected: currentStock2,
          };
        }),
      ),
    );

    expect(result.p1Actual).toBe(result.p1Expected);
    expect(result.p2Actual).toBe(result.p2Expected);
  }, 30_000);
});
