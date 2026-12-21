import { OrderId, OrderNumber, PaymentId, ProductId } from "@amerik/contracts";
import { describe, expect, it } from "vite-plus/test";
import * as Predicate from "effect/Predicate";
import * as fc from "fast-check";

import {
  bundleTotalTugrik,
  emptyLedgerState,
  landedUnitCostTugrik,
  LedgerCommand,
  orderBalance,
  orderPaidTotal,
  reduceOrderLedger,
} from "./order-ledger.ts";
import type { LedgerState } from "./order-ledger.ts";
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

const HOUR_MS = 3_600_000;

const productIdAt = (index: number): ProductId =>
  ProductId.make(`01940000-0000-7000-8000-${String(index).padStart(12, "0")}`);

const orderIdAt = (index: number): OrderId =>
  OrderId.make(`01940000-0001-7000-8000-${String(index).padStart(12, "0")}`);

const paymentIdAt = (index: number): PaymentId =>
  PaymentId.make(`01940000-0002-7000-8000-${String(index).padStart(12, "0")}`);

const P1 = productIdAt(1);

const P2 = productIdAt(2);

const P3 = productIdAt(3);

const PRODUCTS = [P1, P2, P3] as const;

const isStockMoved = Predicate.isTagged("StockMoved");

const isOversold = Predicate.isTagged("OversoldAlert");

const isCapi = Predicate.isTagged("CapiPurchase");

const isRefundOwed = Predicate.isTagged("RefundOwed");

describe("order-ledger pure reducer", () => {
  it("verifies core invariants across 1,000 fast-check command sequences", () => {
    const commandArb = fc.oneof(
      fc.record({
        kind: fc.constant("place" as const),
        orderSlot: fc.integer({ min: 0, max: 3 }),
        source: fc.constantFrom(
          "web" as const,
          "brand_site" as const,
          "messenger_bot" as const,
          "phone" as const,
        ),
        terms: fc.constantFrom("prepay" as const, "cod" as const),
        productSlot: fc.integer({ min: 0, max: 2 }),
        quantity: fc.integer({ min: 1, max: 4 }),
        unitPrice: fc.constantFrom(25_000, 45_000, 60_000),
      }),
      fc.record({
        kind: fc.constant("pay" as const),
        orderSlot: fc.integer({ min: 0, max: 3 }),
        amount: fc.constantFrom(-25_000, 15_000, 32_000, 52_000, 67_000, 100_000),
        method: fc.constantFrom("qpay" as const, "transfer" as const, "cash" as const),
        dupLastRef: fc.boolean(),
      }),
      fc.record({
        kind: fc.constant("ready" as const),
        orderSlot: fc.integer({ min: 0, max: 3 }),
      }),
      fc.record({
        kind: fc.constant("edit" as const),
        orderSlot: fc.integer({ min: 0, max: 3 }),
        productSlot: fc.integer({ min: 0, max: 2 }),
        quantity: fc.integer({ min: 1, max: 3 }),
        unitPrice: fc.constantFrom(25_000, 45_000),
      }),
      fc.record({
        kind: fc.constant("ship" as const),
        orderSlot: fc.integer({ min: 0, max: 3 }),
        provider: fc.constantFrom(
          "tu_delivery" as const,
          "local_courier" as const,
          "pickup" as const,
        ),
        getMoney: fc.constantFrom(0, 50_000),
      }),
      fc.record({
        kind: fc.constant("deliver" as const),
        orderSlot: fc.integer({ min: 0, max: 3 }),
      }),
      fc.record({
        kind: fc.constant("cancel" as const),
        orderSlot: fc.integer({ min: 0, max: 3 }),
      }),
      fc.record({
        kind: fc.constant("auto_cancel" as const),
        elapsedHours: fc.constantFrom(12, 71, 72, 96),
      }),
    );

    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 5 }),
        fc.integer({ min: 0, max: 5 }),
        fc.array(commandArb, { minLength: 1, maxLength: 30 }),
        (s1, s2, commands) => {
          const initialStock = new Map<ProductId, number | null>([
            [P1, s1],
            [P2, s2],
            [P3, null],
          ]);

          let state: LedgerState = emptyLedgerState(initialStock);

          const stockDeltaByProduct = new Map<ProductId, number>([
            [P1, 0],
            [P2, 0],
            [P3, 0],
          ]);

          const capiCountByOrder = new Map<OrderId, number>();
          let paySeq = 0;
          let lastRef: string | null = null;
          let nowMs = BASE_MS;
          const violations: Array<string> = [];

          for (const raw of commands) {
            nowMs += HOUR_MS;
            const oid = orderIdAt(raw.kind === "auto_cancel" ? 0 : raw.orderSlot);
            let cmd: LedgerCommand;

            switch (raw.kind) {
              case "place":
                cmd = LedgerCommand.PlaceOrder({
                  id: oid,
                  number: OrderNumber.make(10000 + raw.orderSlot),
                  source: raw.source,
                  terms: raw.terms,
                  fulfillment: "courier",
                  lines: [
                    {
                      productId: PRODUCTS[raw.productSlot] ?? P1,
                      quantity: raw.quantity,
                      unitPrice: raw.unitPrice,
                    },
                  ],
                  deliveryFee: TEST_CONFIG.deliveryFee,
                  nowMs,
                });
                break;

              case "pay": {
                paySeq += 1;

                const ref: string | null =
                  raw.dupLastRef && lastRef !== null
                    ? lastRef
                    : raw.method === "cash"
                      ? null
                      : `ref-${paySeq}`;

                cmd = LedgerCommand.RecordPayment({
                  id: paymentIdAt(paySeq),
                  orderId: oid,
                  amount: raw.amount,
                  method: raw.method,
                  providerRef: ref,
                  nowMs,
                });

                lastRef = ref !== null && !raw.dupLastRef ? ref : lastRef;

                break;
              }

              case "ready":
                cmd = LedgerCommand.MarkReadyToPack({ orderId: oid, nowMs });
                break;

              case "edit":
                cmd = LedgerCommand.EditOrder({
                  orderId: oid,
                  lines: [
                    {
                      productId: PRODUCTS[raw.productSlot] ?? P1,
                      quantity: raw.quantity,
                      unitPrice: raw.unitPrice,
                    },
                  ],
                  deliveryFee: TEST_CONFIG.deliveryFee,
                  nowMs,
                });
                break;

              case "ship":
                cmd = LedgerCommand.ShipOrder({
                  orderId: oid,
                  provider: raw.provider,
                  getMoney: raw.getMoney,
                  nowMs,
                });
                break;

              case "deliver":
                cmd = LedgerCommand.DeliverOrder({ orderId: oid, nowMs });
                break;

              case "cancel":
                cmd = LedgerCommand.CancelOrder({ orderId: oid, nowMs });
                break;

              case "auto_cancel":
                nowMs = BASE_MS + raw.elapsedHours * HOUR_MS;
                cmd = LedgerCommand.AutoCancelExpired({ nowMs });
                break;
            }

            const result = reduceOrderLedger(state, cmd, TEST_CONFIG);

            const prevState = state;
            state = result.ok ? result.state : state;

            const events = result.ok ? result.events : [];

            for (const event of events) {
              const _delta = isStockMoved(event)
                ? stockDeltaByProduct.set(
                    event.productId,
                    (stockDeltaByProduct.get(event.productId) ?? 0) + event.delta,
                  )
                : undefined;

              const prevStock = isOversold(event) ? (prevState.stock.get(event.productId) ?? 0) : 0;

              const _oversold =
                isOversold(event) && (prevStock < 0 || event.stock >= 0)
                  ? violations.push(`oversold_crossing:${event.productId}`)
                  : undefined;

              const nextCapiCount = isCapi(event)
                ? (capiCountByOrder.get(event.orderId) ?? 0) + 1
                : 0;

              const _capi = isCapi(event)
                ? (capiCountByOrder.set(event.orderId, nextCapiCount),
                  nextCapiCount !== 1 ? violations.push(`capi_dup:${event.orderId}`) : undefined)
                : undefined;
            }

            const orderViolations = result.ok
              ? [...state.orders.values()].flatMap((order) => {
                  const sumPayments = state.payments.reduce(
                    (sum, payment) => (payment.orderId === order.id ? sum + payment.amount : sum),
                    0,
                  );

                  return [
                    ...(orderBalance(state, order) !== order.total - sumPayments
                      ? [`balance_mismatch:${order.id}`]
                      : []),
                    ...(orderPaidTotal(state, order.id) !== sumPayments
                      ? [`paid_mismatch:${order.id}`]
                      : []),
                    ...((order.source === "web" || order.source === "brand_site") &&
                    order.terms !== "prepay"
                      ? [`web_cod:${order.id}`]
                      : []),
                    ...((order.status === "ready_to_pack" ||
                      order.status === "shipped" ||
                      order.status === "delivered") &&
                    !order.stockDeducted
                      ? [`stock_not_deducted:${order.id}`]
                      : []),
                  ];
                })
              : [];

            const stockViolations = result.ok
              ? PRODUCTS.flatMap((pid) => {
                  const init = initialStock.get(pid) ?? null;
                  const delta = stockDeltaByProduct.get(pid) ?? 0;
                  const actual = state.stock.get(pid) ?? null;

                  return delta !== 0 && actual !== (init ?? 0) + delta
                    ? [`stock_conservation:${pid}`]
                    : [];
                })
              : [];

            violations.push(...orderViolations, ...stockViolations);
          }

          expect(violations).toEqual([]);
        },
      ),
      { numRuns: 1000 },
    );
  });

  it("deducts COD stock at ready_to_pack, never auto-cancels COD, and rejects TU cash collection", () => {
    const oCod = orderIdAt(10);
    const oWeb = orderIdAt(11);
    const state0 = emptyLedgerState(new Map([[P1, 2]]));

    const placeCod = reduceOrderLedger(
      state0,
      LedgerCommand.PlaceOrder({
        id: oCod,
        number: OrderNumber.make(10010),
        source: "messenger_bot",
        terms: "cod",
        fulfillment: "courier",
        lines: [{ productId: P1, quantity: 1, unitPrice: 40_000 }],
        deliveryFee: TEST_CONFIG.deliveryFee,
        nowMs: BASE_MS,
      }),
      TEST_CONFIG,
    );

    expect(placeCod.ok).toBe(true);
    const state1 = placeCod.ok ? placeCod.state : state0;
    expect(state1.stock.get(P1)).toBe(2);

    const autoCancel = reduceOrderLedger(
      state1,
      LedgerCommand.AutoCancelExpired({ nowMs: BASE_MS + 96 * HOUR_MS }),
      TEST_CONFIG,
    );

    expect(autoCancel.ok).toBe(true);
    const state2 = autoCancel.ok ? autoCancel.state : state1;
    expect(state2.orders.get(oCod)?.status).toBe("new");

    const ready = reduceOrderLedger(
      state2,
      LedgerCommand.MarkReadyToPack({ orderId: oCod, nowMs: BASE_MS + 97 * HOUR_MS }),
      TEST_CONFIG,
    );

    expect(ready.ok).toBe(true);
    const state3 = ready.ok ? ready.state : state2;
    expect(state3.stock.get(P1)).toBe(1);

    const badTu = reduceOrderLedger(
      state3,
      LedgerCommand.ShipOrder({
        orderId: oCod,
        provider: "tu_delivery",
        getMoney: 0,
        nowMs: BASE_MS + 98 * HOUR_MS,
      }),
      TEST_CONFIG,
    );

    expect(badTu.ok).toBe(false);

    const badWeb = reduceOrderLedger(
      state3,
      LedgerCommand.PlaceOrder({
        id: oWeb,
        number: OrderNumber.make(10011),
        source: "web",
        terms: "cod",
        fulfillment: "courier",
        lines: [{ productId: P1, quantity: 1, unitPrice: 40_000 }],
        deliveryFee: TEST_CONFIG.deliveryFee,
        nowMs: BASE_MS,
      }),
      TEST_CONFIG,
    );

    expect(badWeb.ok).toBe(false);
  });

  it("records late payment on cancelled prepay order and emits RefundOwed", () => {
    const o1 = orderIdAt(20);
    const state0 = emptyLedgerState(new Map([[P1, 5]]));

    const placed = reduceOrderLedger(
      state0,
      LedgerCommand.PlaceOrder({
        id: o1,
        number: OrderNumber.make(10020),
        source: "web",
        terms: "prepay",
        fulfillment: "courier",
        lines: [{ productId: P1, quantity: 1, unitPrice: 50_000 }],
        deliveryFee: TEST_CONFIG.deliveryFee,
        nowMs: BASE_MS,
      }),
      TEST_CONFIG,
    );

    expect(placed.ok).toBe(true);
    const state1 = placed.ok ? placed.state : state0;

    const cancelled = reduceOrderLedger(
      state1,
      LedgerCommand.AutoCancelExpired({ nowMs: BASE_MS + 72 * HOUR_MS }),
      TEST_CONFIG,
    );

    expect(cancelled.ok).toBe(true);
    const state2 = cancelled.ok ? cancelled.state : state1;
    expect(state2.orders.get(o1)?.status).toBe("cancelled");

    const latePay = reduceOrderLedger(
      state2,
      LedgerCommand.RecordPayment({
        id: paymentIdAt(20),
        orderId: o1,
        amount: 57_000,
        method: "transfer",
        providerRef: "late-sha",
        nowMs: BASE_MS + 80 * HOUR_MS,
      }),
      TEST_CONFIG,
    );

    expect(latePay.ok).toBe(true);
    expect(latePay.ok ? latePay.state.orders.get(o1)?.status : null).toBe("cancelled");
    expect(latePay.ok ? latePay.events.some(isRefundOwed) : false).toBe(true);
    expect(latePay.ok ? latePay.state.stock.get(P1) : null).toBe(5);
  });

  it("computes bundle discounts and landed unit cost cleanly", () => {
    expect(bundleTotalTugrik(50_000, 1, TEST_CONFIG)).toBe(50_000);
    expect(bundleTotalTugrik(50_000, 2, TEST_CONFIG)).toBe(92_000);
    expect(bundleTotalTugrik(50_000, 3, TEST_CONFIG)).toBe(132_000);
    expect(landedUnitCostTugrik(1500, null, 400, 3450)).toBeNull();
    expect(landedUnitCostTugrik(1500, 0, 400, 3450)).toBeNull();
    expect(landedUnitCostTugrik(1500, 300, 400, 3450)).toBe(65_550);
  });
});
