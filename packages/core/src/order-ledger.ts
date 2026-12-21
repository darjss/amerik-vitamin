import type {
  Fulfillment,
  OrderId,
  OrderNumber,
  OrderSource,
  PaymentId,
  PaymentMethod,
  PaymentTerms,
  ProductId,
} from "@amerik/contracts";
import * as Data from "effect/Data";
import * as Match from "effect/Match";
import * as Option from "effect/Option";

import { reducerErr, reducerOk } from "./ports.ts";
import type { DeliveryProvider, ReducerResult, StoreConfig } from "./ports.ts";

export type LedgerOrderStatus =
  | "new"
  | "paid"
  | "ready_to_pack"
  | "shipped"
  | "delivered"
  | "cancelled";

export interface LedgerLine {
  readonly productId: ProductId;
  readonly quantity: number;
  readonly unitPrice: number;
}

export interface LedgerPayment {
  readonly id: PaymentId;
  readonly orderId: OrderId;
  readonly amount: number;
  readonly method: PaymentMethod;
  readonly providerRef: string | null;
  readonly createdAtMs: number;
}

export interface LedgerOrder {
  readonly id: OrderId;
  readonly number: OrderNumber;
  readonly source: OrderSource;
  readonly terms: PaymentTerms;
  readonly fulfillment: Fulfillment;
  readonly status: LedgerOrderStatus;
  readonly lines: ReadonlyArray<LedgerLine>;
  readonly deliveryFee: number;
  readonly total: number;
  readonly stockDeducted: boolean;
  readonly capiEmitted: boolean;
  readonly createdAtMs: number;
}

export interface LedgerState {
  readonly orders: ReadonlyMap<OrderId, LedgerOrder>;
  readonly payments: ReadonlyArray<LedgerPayment>;
  readonly stock: ReadonlyMap<ProductId, number | null>;
  readonly providerRefs: ReadonlyMap<
    string,
    { readonly orderId: OrderId; readonly amount: number }
  >;
  readonly oversoldAlerted: ReadonlySet<ProductId>;
}

export const emptyLedgerState = (
  initialStock: ReadonlyMap<ProductId, number | null> = new Map(),
): LedgerState => ({
  orders: new Map(),
  payments: [],
  stock: new Map(initialStock),
  providerRefs: new Map(),
  oversoldAlerted: new Set(),
});

export type LedgerCommand = Data.TaggedEnum<{
  readonly PlaceOrder: {
    readonly id: OrderId;
    readonly number: OrderNumber;
    readonly source: OrderSource;
    readonly terms: PaymentTerms;
    readonly fulfillment: Fulfillment;
    readonly lines: ReadonlyArray<LedgerLine>;
    readonly deliveryFee: number;
    readonly nowMs: number;
  };
  readonly RecordPayment: {
    readonly id: PaymentId;
    readonly orderId: OrderId;
    readonly amount: number;
    readonly method: PaymentMethod;
    readonly providerRef: string | null;
    readonly nowMs: number;
  };
  readonly MarkReadyToPack: { readonly orderId: OrderId; readonly nowMs: number };
  readonly EditOrder: {
    readonly orderId: OrderId;
    readonly lines: ReadonlyArray<LedgerLine>;
    readonly deliveryFee: number;
    readonly nowMs: number;
  };
  readonly ShipOrder: {
    readonly orderId: OrderId;
    readonly provider: DeliveryProvider;
    readonly getMoney: number;
    readonly nowMs: number;
  };
  readonly DeliverOrder: { readonly orderId: OrderId; readonly nowMs: number };
  readonly CancelOrder: { readonly orderId: OrderId; readonly nowMs: number };
  readonly AutoCancelExpired: { readonly nowMs: number };
}>;

export const LedgerCommand = Data.taggedEnum<LedgerCommand>();

export type LedgerEvent = Data.TaggedEnum<{
  readonly OrderPlaced: { readonly orderId: OrderId; readonly total: number };
  readonly OrderPaid: { readonly orderId: OrderId };
  readonly OrderReadyToPack: { readonly orderId: OrderId };
  readonly OrderEdited: { readonly orderId: OrderId; readonly total: number };
  readonly OrderShipped: {
    readonly orderId: OrderId;
    readonly provider: DeliveryProvider;
    readonly getMoney: number;
  };
  readonly OrderDelivered: { readonly orderId: OrderId };
  readonly OrderCancelled: { readonly orderId: OrderId; readonly autoCancelled: boolean };
  readonly PaymentRecorded: {
    readonly paymentId: PaymentId;
    readonly orderId: OrderId;
    readonly amount: number;
    readonly method: PaymentMethod;
    readonly balance: number;
  };
  readonly StockMoved: {
    readonly productId: ProductId;
    readonly orderId: OrderId;
    readonly delta: number;
    readonly reason: "sale" | "cancel" | "edit";
    readonly after: number;
  };
  readonly OversoldAlert: { readonly productId: ProductId; readonly stock: number };
  readonly RefundOwed: { readonly orderId: OrderId; readonly refundAmount: number };
  readonly CapiPurchase: {
    readonly orderId: OrderId;
    readonly valueTugrik: number;
    readonly eventTimeMs: number;
  };
}>;

export const LedgerEvent = Data.taggedEnum<LedgerEvent>();

export type LedgerError = Data.TaggedEnum<{
  readonly CodNotAllowed: { readonly source: OrderSource };
  readonly DuplicateLine: { readonly productId: ProductId };
  readonly EmptyLines: Record<never, never>;
  readonly InvalidQuantity: { readonly productId: ProductId };
  readonly InvalidPaymentAmount: { readonly amount: number };
  readonly OrderAlreadyExists: { readonly orderId: OrderId };
  readonly OrderNotFound: { readonly orderId: OrderId };
  readonly WrongOrderStatus: { readonly orderId: OrderId; readonly status: LedgerOrderStatus };
  readonly InvalidDeliveryRoute: {
    readonly orderId: OrderId;
    readonly provider: DeliveryProvider;
    readonly reason: string;
  };
  readonly RefundExceedsPaid: { readonly orderId: OrderId; readonly paid: number };
  readonly PaymentConflict: { readonly providerRef: string };
}>;

export const LedgerError = Data.taggedEnum<LedgerError>();

export const orderPaidTotal = (state: LedgerState, orderId: OrderId): number =>
  state.payments.reduce(
    (paid, payment) => (payment.orderId === orderId ? paid + payment.amount : paid),
    0,
  );

export const orderBalance = (state: LedgerState, order: LedgerOrder): number =>
  order.total - orderPaidTotal(state, order.id);

const computeTotal = (lines: ReadonlyArray<LedgerLine>, deliveryFee: number): number =>
  lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, deliveryFee);

const validateLines = (lines: ReadonlyArray<LedgerLine>): LedgerError | null => {
  const seen = new Set<ProductId>();
  const invalid = lines.find((line) => !Number.isInteger(line.quantity) || line.quantity <= 0);
  const dup = lines.find((line) => seen.has(line.productId) || (seen.add(line.productId), false));

  return lines.length === 0
    ? LedgerError.EmptyLines()
    : invalid !== undefined
      ? LedgerError.InvalidQuantity({ productId: invalid.productId })
      : dup !== undefined
        ? LedgerError.DuplicateLine({ productId: dup.productId })
        : null;
};

const applyStockMove = (
  stock: Map<ProductId, number | null>,
  oversoldAlerted: Set<ProductId>,
  events: Array<LedgerEvent>,
  productId: ProductId,
  orderId: OrderId,
  delta: number,
  reason: "sale" | "cancel" | "edit",
) =>
  Match.value(delta).pipe(
    Match.when(0, () => undefined),
    Match.orElse((change) => {
      const previous = stock.get(productId) ?? null;
      const after = (previous ?? 0) + change;

      stock.set(productId, after);
      events.push(LedgerEvent.StockMoved({ productId, orderId, delta: change, reason, after }));

      return after < 0 && !oversoldAlerted.has(productId)
        ? (oversoldAlerted.add(productId),
          events.push(LedgerEvent.OversoldAlert({ productId, stock: after })))
        : after >= 0 && oversoldAlerted.has(productId)
          ? oversoldAlerted.delete(productId)
          : undefined;
    }),
  );

const moveOrderLines = (
  state: LedgerState,
  order: LedgerOrder,
  sign: 1 | -1,
  reason: "sale" | "cancel",
  events: Array<LedgerEvent>,
) => {
  const stock = new Map(state.stock);
  const oversoldAlerted = new Set(state.oversoldAlerted);
  const sorted = [...order.lines].sort((a, b) => a.productId.localeCompare(b.productId));

  for (const line of sorted) {
    applyStockMove(
      stock,
      oversoldAlerted,
      events,
      line.productId,
      order.id,
      sign * line.quantity,
      reason,
    );
  }

  return { stock, oversoldAlerted };
};

const isWebSource = (source: OrderSource): boolean => source === "web" || source === "brand_site";

const isClosedStatus = (status: LedgerOrderStatus): boolean =>
  status === "shipped" || status === "delivered" || status === "cancelled";

const withOrder = (
  state: LedgerState,
  orderId: OrderId,
  onFound: (order: LedgerOrder) => ReducerResult<LedgerState, LedgerEvent, LedgerError>,
): ReducerResult<LedgerState, LedgerEvent, LedgerError> =>
  Option.match(Option.fromNullishOr(state.orders.get(orderId)), {
    onNone: () => reducerErr(LedgerError.OrderNotFound({ orderId })),
    onSome: onFound,
  });

const ensureStockDeducted = (state: LedgerState, order: LedgerOrder, events: Array<LedgerEvent>) =>
  order.stockDeducted
    ? { stock: state.stock, oversoldAlerted: state.oversoldAlerted, stockDeducted: true }
    : { ...moveOrderLines(state, order, -1, "sale", events), stockDeducted: true };

const setOrder = (orders: ReadonlyMap<OrderId, LedgerOrder>, order: LedgerOrder) =>
  new Map(orders).set(order.id, order);

const transitionWithStock = (
  state: LedgerState,
  order: LedgerOrder,
  status: LedgerOrderStatus,
  event: LedgerEvent,
) => {
  const events: Array<LedgerEvent> = [];
  const moved = ensureStockDeducted(state, order, events);

  return reducerOk(
    {
      ...state,
      orders: setOrder(state.orders, { ...order, status, stockDeducted: moved.stockDeducted }),
      stock: moved.stock,
      oversoldAlerted: moved.oversoldAlerted,
    },
    [...events, event],
  );
};

const markPaidAndDeduct = (
  state: LedgerState,
  order: LedgerOrder,
  valueTugrik: number,
  nowMs: number,
  baseEvents: ReadonlyArray<LedgerEvent>,
) => {
  const capiEvents = order.capiEmitted
    ? [...baseEvents]
    : [
        ...baseEvents,
        LedgerEvent.CapiPurchase({ orderId: order.id, valueTugrik, eventTimeMs: nowMs }),
      ];

  const events = [...capiEvents, LedgerEvent.OrderPaid({ orderId: order.id })];
  const moved = ensureStockDeducted(state, order, events);

  return {
    order: {
      ...order,
      status: "paid" as const,
      capiEmitted: true,
      stockDeducted: moved.stockDeducted,
    },
    stock: moved.stock,
    oversoldAlerted: moved.oversoldAlerted,
    events,
  };
};

const settleActivePayment = (
  state: LedgerState,
  order: LedgerOrder,
  balanceAfter: number,
  nowMs: number,
  baseEvents: ReadonlyArray<LedgerEvent>,
) => {
  const shouldMarkPaid = order.terms === "prepay" && order.status === "new" && balanceAfter <= 0;

  return shouldMarkPaid
    ? markPaidAndDeduct(state, order, order.total, nowMs, baseEvents)
    : balanceAfter <= 0 && !order.capiEmitted
      ? {
          order: { ...order, capiEmitted: true },
          stock: state.stock,
          oversoldAlerted: state.oversoldAlerted,
          events: [
            ...baseEvents,
            LedgerEvent.CapiPurchase({
              orderId: order.id,
              valueTugrik: order.total,
              eventTimeMs: nowMs,
            }),
          ],
        }
      : {
          order,
          stock: state.stock,
          oversoldAlerted: state.oversoldAlerted,
          events: [...baseEvents],
        };
};

const diffOrderLines = (
  state: LedgerState,
  order: LedgerOrder,
  nextLines: ReadonlyArray<LedgerLine>,
  events: Array<LedgerEvent>,
) => {
  const workingStock = new Map(state.stock);
  const workingOversold = new Set(state.oversoldAlerted);

  const countBy = (lines: ReadonlyArray<LedgerLine>) =>
    new Map(lines.map((line) => [line.productId, line.quantity]));

  const prevByProduct = countBy(order.lines);
  const nextByProduct = countBy(nextLines);

  const allProducts = [...new Set([...prevByProduct.keys(), ...nextByProduct.keys()])].sort(
    (a, b) => a.localeCompare(b),
  );

  for (const productId of allProducts) {
    const delta = (prevByProduct.get(productId) ?? 0) - (nextByProduct.get(productId) ?? 0);
    applyStockMove(workingStock, workingOversold, events, productId, order.id, delta, "edit");
  }

  return { stock: workingStock, oversoldAlerted: workingOversold };
};

export const reduceOrderLedger = (
  state: LedgerState,
  cmd: LedgerCommand,
  config: StoreConfig,
): ReducerResult<LedgerState, LedgerEvent, LedgerError> =>
  LedgerCommand.$match(cmd, {
    PlaceOrder: (input) => {
      const lineErr = validateLines(input.lines);
      const total = computeTotal(input.lines, input.deliveryFee);

      const order: LedgerOrder = {
        id: input.id,
        number: input.number,
        source: input.source,
        terms: input.terms,
        fulfillment: input.fulfillment,
        status: "new",
        lines: input.lines,
        deliveryFee: input.deliveryFee,
        total,
        stockDeducted: false,
        capiEmitted: false,
        createdAtMs: input.nowMs,
      };

      return state.orders.has(input.id)
        ? reducerErr(LedgerError.OrderAlreadyExists({ orderId: input.id }))
        : isWebSource(input.source) && input.terms === "cod"
          ? reducerErr(LedgerError.CodNotAllowed({ source: input.source }))
          : lineErr !== null
            ? reducerErr(lineErr)
            : reducerOk({ ...state, orders: setOrder(state.orders, order) }, [
                LedgerEvent.OrderPlaced({ orderId: order.id, total }),
              ]);
    },

    RecordPayment: (input) =>
      withOrder(state, input.orderId, (order) => {
        const existingRef =
          input.providerRef !== null ? state.providerRefs.get(input.providerRef) : undefined;

        const paidBefore = orderPaidTotal(state, order.id);

        const applyPayment = () => {
          const paidAfter = paidBefore + input.amount;
          const balanceAfter = order.total - paidAfter;

          const payment: LedgerPayment = {
            id: input.id,
            orderId: order.id,
            amount: input.amount,
            method: input.method,
            providerRef: input.providerRef,
            createdAtMs: input.nowMs,
          };

          const providerRefs = new Map(state.providerRefs);

          const _stored =
            input.providerRef !== null
              ? providerRefs.set(input.providerRef, { orderId: order.id, amount: input.amount })
              : undefined;

          const baseEvents: Array<LedgerEvent> = [
            LedgerEvent.PaymentRecorded({
              paymentId: payment.id,
              orderId: order.id,
              amount: input.amount,
              method: input.method,
              balance: balanceAfter,
            }),
          ];

          const settled =
            order.status === "cancelled"
              ? {
                  order,
                  stock: state.stock,
                  oversoldAlerted: state.oversoldAlerted,
                  events:
                    paidAfter > 0
                      ? [
                          ...baseEvents,
                          LedgerEvent.RefundOwed({ orderId: order.id, refundAmount: paidAfter }),
                        ]
                      : baseEvents,
                }
              : settleActivePayment(state, order, balanceAfter, input.nowMs, baseEvents);

          return reducerOk(
            {
              orders: setOrder(state.orders, settled.order),
              payments: [...state.payments, payment],
              stock: settled.stock,
              providerRefs,
              oversoldAlerted: settled.oversoldAlerted,
            },
            settled.events,
          );
        };

        return !Number.isInteger(input.amount) || input.amount === 0
          ? reducerErr(LedgerError.InvalidPaymentAmount({ amount: input.amount }))
          : existingRef !== undefined
            ? existingRef.orderId === input.orderId && existingRef.amount === input.amount
              ? reducerOk(state, [])
              : reducerErr(LedgerError.PaymentConflict({ providerRef: input.providerRef ?? "" }))
            : input.amount < 0 && -input.amount > paidBefore
              ? reducerErr(LedgerError.RefundExceedsPaid({ orderId: order.id, paid: paidBefore }))
              : applyPayment();
      }),

    MarkReadyToPack: (input) =>
      withOrder(state, input.orderId, (order) =>
        order.status === "ready_to_pack"
          ? reducerOk(state, [])
          : (order.terms === "prepay" && order.status !== "paid") ||
              (order.terms === "cod" && order.status !== "new")
            ? reducerErr(LedgerError.WrongOrderStatus({ orderId: order.id, status: order.status }))
            : transitionWithStock(
                state,
                order,
                "ready_to_pack",
                LedgerEvent.OrderReadyToPack({ orderId: order.id }),
              ),
      ),

    EditOrder: (input) =>
      withOrder(state, input.orderId, (order) => {
        const lineErr = validateLines(input.lines);

        return isClosedStatus(order.status)
          ? reducerErr(LedgerError.WrongOrderStatus({ orderId: order.id, status: order.status }))
          : lineErr !== null
            ? reducerErr(lineErr)
            : (() => {
                const newTotal = computeTotal(input.lines, input.deliveryFee);
                const events: Array<LedgerEvent> = [];

                const diffed = order.stockDeducted
                  ? diffOrderLines(state, order, input.lines, events)
                  : { stock: state.stock, oversoldAlerted: state.oversoldAlerted };

                const updatedOrder: LedgerOrder = {
                  ...order,
                  lines: input.lines,
                  deliveryFee: input.deliveryFee,
                  total: newTotal,
                };

                const editedEvents = [
                  ...events,
                  LedgerEvent.OrderEdited({ orderId: order.id, total: newTotal }),
                ];

                const balanceAfter = newTotal - orderPaidTotal(state, order.id);

                const finalState =
                  order.terms === "prepay" && order.status === "new" && balanceAfter <= 0
                    ? markPaidAndDeduct(
                        { ...state, stock: diffed.stock, oversoldAlerted: diffed.oversoldAlerted },
                        updatedOrder,
                        newTotal,
                        input.nowMs,
                        editedEvents,
                      )
                    : {
                        order: updatedOrder,
                        stock: diffed.stock,
                        oversoldAlerted: diffed.oversoldAlerted,
                        events: editedEvents,
                      };

                return reducerOk(
                  {
                    ...state,
                    orders: setOrder(state.orders, finalState.order),
                    stock: finalState.stock,
                    oversoldAlerted: finalState.oversoldAlerted,
                  },
                  finalState.events,
                );
              })();
      }),

    ShipOrder: (input) =>
      withOrder(state, input.orderId, (order) =>
        order.status !== "ready_to_pack" && order.status !== "paid"
          ? reducerErr(LedgerError.WrongOrderStatus({ orderId: order.id, status: order.status }))
          : input.provider === "tu_delivery" && (input.getMoney !== 0 || order.terms === "cod")
            ? reducerErr(
                LedgerError.InvalidDeliveryRoute({
                  orderId: order.id,
                  provider: input.provider,
                  reason:
                    input.getMoney !== 0
                      ? "tu_get_money_must_be_zero"
                      : "cod_must_use_local_courier",
                }),
              )
            : transitionWithStock(
                state,
                order,
                "shipped",
                LedgerEvent.OrderShipped({
                  orderId: order.id,
                  provider: input.provider,
                  getMoney: input.getMoney,
                }),
              ),
      ),

    DeliverOrder: (input) =>
      withOrder(state, input.orderId, (order) =>
        order.status !== "shipped"
          ? reducerErr(LedgerError.WrongOrderStatus({ orderId: order.id, status: order.status }))
          : reducerOk(
              { ...state, orders: setOrder(state.orders, { ...order, status: "delivered" }) },
              [LedgerEvent.OrderDelivered({ orderId: order.id })],
            ),
      ),

    CancelOrder: (input) =>
      withOrder(state, input.orderId, (order) =>
        isClosedStatus(order.status)
          ? reducerErr(LedgerError.WrongOrderStatus({ orderId: order.id, status: order.status }))
          : (() => {
              const events: Array<LedgerEvent> = [];

              const restored = order.stockDeducted
                ? moveOrderLines(state, order, 1, "cancel", events)
                : { stock: state.stock, oversoldAlerted: state.oversoldAlerted };

              const paid = orderPaidTotal(state, order.id);

              const refund =
                paid > 0 ? [LedgerEvent.RefundOwed({ orderId: order.id, refundAmount: paid })] : [];

              const orders = setOrder(state.orders, {
                ...order,
                status: "cancelled",
                stockDeducted: false,
              });

              return reducerOk({ ...state, orders, ...restored }, [
                ...events,
                LedgerEvent.OrderCancelled({ orderId: order.id, autoCancelled: false }),
                ...refund,
              ]);
            })(),
      ),

    AutoCancelExpired: (input) => {
      const expiryMs = config.autoCancelPrepayHours * 3_600_000;
      const orders = new Map(state.orders);
      const events: Array<LedgerEvent> = [];

      for (const [id, order] of orders) {
        const expired =
          order.terms === "prepay" &&
          order.status === "new" &&
          orderPaidTotal(state, id) <= 0 &&
          input.nowMs - order.createdAtMs >= expiryMs;

        const _ = expired
          ? (orders.set(id, { ...order, status: "cancelled" }),
            events.push(LedgerEvent.OrderCancelled({ orderId: id, autoCancelled: true })))
          : undefined;
      }

      return reducerOk({ ...state, orders }, events);
    },
  });

export const bundleTotalTugrik = (unitPrice: number, quantity: number, config: StoreConfig) => {
  const pct =
    quantity >= 3 ? config.bundle3DiscountPct : quantity === 2 ? config.bundle2DiscountPct : 0;

  return Math.round((unitPrice * quantity * (100 - pct)) / 100);
};

export const landedUnitCostTugrik = (
  itemUsdCents: number,
  weightGrams: number | null,
  sharedShippingUsdCents: number,
  fxRate: number,
) =>
  weightGrams === null || weightGrams <= 0
    ? null
    : Math.round(((itemUsdCents + sharedShippingUsdCents) * fxRate) / 100);
