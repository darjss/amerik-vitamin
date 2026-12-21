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
  readonly MarkReadyToPack: {
    readonly orderId: OrderId;
    readonly nowMs: number;
  };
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
  readonly DeliverOrder: {
    readonly orderId: OrderId;
    readonly nowMs: number;
  };
  readonly CancelOrder: {
    readonly orderId: OrderId;
    readonly nowMs: number;
  };
  readonly AutoCancelExpired: {
    readonly nowMs: number;
  };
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

export const orderPaidTotal = (state: LedgerState, orderId: OrderId): number => {
  let paid = 0;

  for (const payment of state.payments) {
    if (payment.orderId === orderId) paid += payment.amount;
  }

  return paid;
};

export const orderBalance = (state: LedgerState, order: LedgerOrder): number =>
  order.total - orderPaidTotal(state, order.id);

const computeTotal = (lines: ReadonlyArray<LedgerLine>, deliveryFee: number): number => {
  let sum = deliveryFee;

  for (const line of lines) {
    sum += line.quantity * line.unitPrice;
  }

  return sum;
};

const validateLines = (lines: ReadonlyArray<LedgerLine>): LedgerError | null => {
  if (lines.length === 0) return LedgerError.EmptyLines();

  const seen = new Set<ProductId>();

  for (const line of lines) {
    if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
      return LedgerError.InvalidQuantity({ productId: line.productId });
    }

    if (seen.has(line.productId)) {
      return LedgerError.DuplicateLine({ productId: line.productId });
    }

    seen.add(line.productId);
  }

  return null;
};

const applyStockMove = (
  stock: Map<ProductId, number | null>,
  oversoldAlerted: Set<ProductId>,
  events: Array<LedgerEvent>,
  productId: ProductId,
  orderId: OrderId,
  delta: number,
  reason: "sale" | "cancel" | "edit",
) => {
  if (delta === 0) return;

  const previous = stock.get(productId) ?? null;
  const before = previous ?? 0;
  const after = before + delta;

  stock.set(productId, after);
  events.push(LedgerEvent.StockMoved({ productId, orderId, delta, reason, after }));

  if (after < 0 && !oversoldAlerted.has(productId)) {
    oversoldAlerted.add(productId);
    events.push(LedgerEvent.OversoldAlert({ productId, stock: after }));
  } else if (after >= 0 && oversoldAlerted.has(productId)) {
    oversoldAlerted.delete(productId);
  }
};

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

/** Pure synchronous order, stock, balance and outbox reducer. */
export const reduceOrderLedger = (
  state: LedgerState,
  cmd: LedgerCommand,
  config: StoreConfig,
): ReducerResult<LedgerState, LedgerEvent, LedgerError> =>
  LedgerCommand.$match(cmd, {
    PlaceOrder: (input) => {
      if (state.orders.has(input.id)) {
        return reducerErr(LedgerError.OrderAlreadyExists({ orderId: input.id }));
      }

      if (isWebSource(input.source) && input.terms === "cod") {
        return reducerErr(LedgerError.CodNotAllowed({ source: input.source }));
      }

      const lineErr = validateLines(input.lines);

      if (lineErr !== null) return reducerErr(lineErr);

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

      const orders = new Map(state.orders);
      orders.set(order.id, order);

      return reducerOk({ ...state, orders }, [
        LedgerEvent.OrderPlaced({ orderId: order.id, total }),
      ]);
    },

    RecordPayment: (input) => {
      const order = state.orders.get(input.orderId);

      if (!order) return reducerErr(LedgerError.OrderNotFound({ orderId: input.orderId }));

      if (!Number.isInteger(input.amount) || input.amount === 0) {
        return reducerErr(LedgerError.InvalidPaymentAmount({ amount: input.amount }));
      }

      if (input.providerRef !== null) {
        const existing = state.providerRefs.get(input.providerRef);

        if (existing) {
          if (existing.orderId === input.orderId && existing.amount === input.amount) {
            return reducerOk(state, []);
          }

          return reducerErr(LedgerError.PaymentConflict({ providerRef: input.providerRef }));
        }
      }

      const paidBefore = orderPaidTotal(state, order.id);

      if (input.amount < 0 && -input.amount > paidBefore) {
        return reducerErr(LedgerError.RefundExceedsPaid({ orderId: order.id, paid: paidBefore }));
      }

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

      const payments = [...state.payments, payment];
      const providerRefs = new Map(state.providerRefs);

      if (input.providerRef !== null) {
        providerRefs.set(input.providerRef, { orderId: order.id, amount: input.amount });
      }

      const events: Array<LedgerEvent> = [
        LedgerEvent.PaymentRecorded({
          paymentId: payment.id,
          orderId: order.id,
          amount: input.amount,
          method: input.method,
          balance: balanceAfter,
        }),
      ];

      let nextOrder: LedgerOrder = order;
      let nextStock = state.stock;
      let nextOversold = state.oversoldAlerted;

      if (order.status === "cancelled") {
        if (paidAfter > 0) {
          events.push(LedgerEvent.RefundOwed({ orderId: order.id, refundAmount: paidAfter }));
        }
      } else {
        if (balanceAfter <= 0 && !order.capiEmitted) {
          nextOrder = { ...nextOrder, capiEmitted: true };
          events.push(
            LedgerEvent.CapiPurchase({
              orderId: order.id,
              valueTugrik: order.total,
              eventTimeMs: input.nowMs,
            }),
          );
        }

        if (order.terms === "prepay" && order.status === "new" && balanceAfter <= 0) {
          nextOrder = { ...nextOrder, status: "paid" };
          events.push(LedgerEvent.OrderPaid({ orderId: order.id }));

          if (!nextOrder.stockDeducted) {
            const moved = moveOrderLines(state, nextOrder, -1, "sale", events);
            nextStock = moved.stock;
            nextOversold = moved.oversoldAlerted;
            nextOrder = { ...nextOrder, stockDeducted: true };
          }
        }
      }

      const orders = new Map(state.orders);
      orders.set(order.id, nextOrder);

      return reducerOk(
        {
          orders,
          payments,
          stock: nextStock,
          providerRefs,
          oversoldAlerted: nextOversold,
        },
        events,
      );
    },

    MarkReadyToPack: (input) => {
      const order = state.orders.get(input.orderId);

      if (!order) return reducerErr(LedgerError.OrderNotFound({ orderId: input.orderId }));

      if (order.status === "ready_to_pack") return reducerOk(state, []);

      if (order.terms === "prepay" && order.status !== "paid") {
        return reducerErr(
          LedgerError.WrongOrderStatus({ orderId: order.id, status: order.status }),
        );
      }

      if (order.terms === "cod" && order.status !== "new") {
        return reducerErr(
          LedgerError.WrongOrderStatus({ orderId: order.id, status: order.status }),
        );
      }

      const events: Array<LedgerEvent> = [];
      let nextStock = state.stock;
      let nextOversold = state.oversoldAlerted;
      let stockDeducted = order.stockDeducted;

      if (!stockDeducted) {
        const moved = moveOrderLines(state, order, -1, "sale", events);
        nextStock = moved.stock;
        nextOversold = moved.oversoldAlerted;
        stockDeducted = true;
      }

      events.push(LedgerEvent.OrderReadyToPack({ orderId: order.id }));

      const orders = new Map(state.orders);
      orders.set(order.id, { ...order, status: "ready_to_pack", stockDeducted });

      return reducerOk(
        { ...state, orders, stock: nextStock, oversoldAlerted: nextOversold },
        events,
      );
    },

    EditOrder: (input) => {
      const order = state.orders.get(input.orderId);

      if (!order) return reducerErr(LedgerError.OrderNotFound({ orderId: input.orderId }));

      if (
        order.status === "shipped" ||
        order.status === "delivered" ||
        order.status === "cancelled"
      ) {
        return reducerErr(
          LedgerError.WrongOrderStatus({ orderId: order.id, status: order.status }),
        );
      }

      const lineErr = validateLines(input.lines);

      if (lineErr !== null) return reducerErr(lineErr);

      const newTotal = computeTotal(input.lines, input.deliveryFee);
      const events: Array<LedgerEvent> = [];
      let nextStock = new Map(state.stock);
      let nextOversold = new Set(state.oversoldAlerted);
      let stockDeducted = order.stockDeducted;
      let nextStatus = order.status;
      let capiEmitted = order.capiEmitted;

      if (stockDeducted) {
        const prevByProduct = new Map<ProductId, number>();

        for (const line of order.lines) prevByProduct.set(line.productId, line.quantity);

        const nextByProduct = new Map<ProductId, number>();

        for (const line of input.lines) nextByProduct.set(line.productId, line.quantity);

        const allProducts = [...new Set([...prevByProduct.keys(), ...nextByProduct.keys()])].sort(
          (a, b) => a.localeCompare(b),
        );

        for (const productId of allProducts) {
          const prevQty = prevByProduct.get(productId) ?? 0;
          const nextQty = nextByProduct.get(productId) ?? 0;
          const stockDelta = prevQty - nextQty;

          applyStockMove(nextStock, nextOversold, events, productId, order.id, stockDelta, "edit");
        }
      }

      const updatedOrder: LedgerOrder = {
        ...order,
        lines: input.lines,
        deliveryFee: input.deliveryFee,
        total: newTotal,
        stockDeducted,
      };

      events.push(LedgerEvent.OrderEdited({ orderId: order.id, total: newTotal }));

      const paid = orderPaidTotal(state, order.id);
      const balanceAfter = newTotal - paid;

      if (order.terms === "prepay" && order.status === "new" && balanceAfter <= 0) {
        nextStatus = "paid";
        events.push(LedgerEvent.OrderPaid({ orderId: order.id }));

        if (!capiEmitted) {
          capiEmitted = true;
          events.push(
            LedgerEvent.CapiPurchase({
              orderId: order.id,
              valueTugrik: newTotal,
              eventTimeMs: input.nowMs,
            }),
          );
        }

        if (!stockDeducted) {
          const moved = moveOrderLines(
            { ...state, stock: nextStock, oversoldAlerted: nextOversold },
            updatedOrder,
            -1,
            "sale",
            events,
          );

          nextStock = moved.stock;
          nextOversold = moved.oversoldAlerted;
          stockDeducted = true;
        }
      }

      const orders = new Map(state.orders);
      orders.set(order.id, { ...updatedOrder, status: nextStatus, stockDeducted, capiEmitted });

      return reducerOk(
        { ...state, orders, stock: nextStock, oversoldAlerted: nextOversold },
        events,
      );
    },

    ShipOrder: (input) => {
      const order = state.orders.get(input.orderId);

      if (!order) return reducerErr(LedgerError.OrderNotFound({ orderId: input.orderId }));

      if (order.status !== "ready_to_pack" && order.status !== "paid") {
        return reducerErr(
          LedgerError.WrongOrderStatus({ orderId: order.id, status: order.status }),
        );
      }

      if (input.provider === "tu_delivery" && (input.getMoney !== 0 || order.terms === "cod")) {
        return reducerErr(
          LedgerError.InvalidDeliveryRoute({
            orderId: order.id,
            provider: input.provider,
            reason:
              input.getMoney !== 0 ? "tu_get_money_must_be_zero" : "cod_must_use_local_courier",
          }),
        );
      }

      const events: Array<LedgerEvent> = [];
      let nextStock = state.stock;
      let nextOversold = state.oversoldAlerted;
      let stockDeducted = order.stockDeducted;

      if (!stockDeducted) {
        const moved = moveOrderLines(state, order, -1, "sale", events);
        nextStock = moved.stock;
        nextOversold = moved.oversoldAlerted;
        stockDeducted = true;
      }

      events.push(
        LedgerEvent.OrderShipped({
          orderId: order.id,
          provider: input.provider,
          getMoney: input.getMoney,
        }),
      );

      const orders = new Map(state.orders);
      orders.set(order.id, { ...order, status: "shipped", stockDeducted });

      return reducerOk(
        { ...state, orders, stock: nextStock, oversoldAlerted: nextOversold },
        events,
      );
    },

    DeliverOrder: (input) => {
      const order = state.orders.get(input.orderId);

      if (!order) return reducerErr(LedgerError.OrderNotFound({ orderId: input.orderId }));

      if (order.status !== "shipped") {
        return reducerErr(
          LedgerError.WrongOrderStatus({ orderId: order.id, status: order.status }),
        );
      }

      const orders = new Map(state.orders);
      orders.set(order.id, { ...order, status: "delivered" });

      return reducerOk({ ...state, orders }, [LedgerEvent.OrderDelivered({ orderId: order.id })]);
    },

    CancelOrder: (input) => {
      const order = state.orders.get(input.orderId);

      if (!order) return reducerErr(LedgerError.OrderNotFound({ orderId: input.orderId }));

      if (
        order.status === "shipped" ||
        order.status === "delivered" ||
        order.status === "cancelled"
      ) {
        return reducerErr(
          LedgerError.WrongOrderStatus({ orderId: order.id, status: order.status }),
        );
      }

      const events: Array<LedgerEvent> = [];
      let nextStock = state.stock;
      let nextOversold = state.oversoldAlerted;

      if (order.stockDeducted) {
        const restored = moveOrderLines(state, order, 1, "cancel", events);
        nextStock = restored.stock;
        nextOversold = restored.oversoldAlerted;
      }

      events.push(LedgerEvent.OrderCancelled({ orderId: order.id, autoCancelled: false }));

      const paid = orderPaidTotal(state, order.id);

      if (paid > 0) {
        events.push(LedgerEvent.RefundOwed({ orderId: order.id, refundAmount: paid }));
      }

      const orders = new Map(state.orders);
      orders.set(order.id, { ...order, status: "cancelled", stockDeducted: false });

      return reducerOk(
        { ...state, orders, stock: nextStock, oversoldAlerted: nextOversold },
        events,
      );
    },

    AutoCancelExpired: (input) => {
      const expiryMs = config.autoCancelPrepayHours * 3_600_000;
      const orders = new Map(state.orders);
      const events: Array<LedgerEvent> = [];

      for (const [id, order] of orders) {
        if (
          order.terms === "prepay" &&
          order.status === "new" &&
          orderPaidTotal(state, id) <= 0 &&
          input.nowMs - order.createdAtMs >= expiryMs
        ) {
          orders.set(id, { ...order, status: "cancelled" });
          events.push(LedgerEvent.OrderCancelled({ orderId: id, autoCancelled: true }));
        }
      }

      return reducerOk({ ...state, orders }, events);
    },
  });

/**
 * Storefront bundle pricing in whole integer tugriks (`docs/COMMERCE-RULES.md`, Decision #15).
 * 2-bottle bundle applies `config.bundle2DiscountPct`; 3+ applies `config.bundle3DiscountPct`.
 */
export const bundleTotalTugrik = (unitPrice: number, quantity: number, config: StoreConfig) => {
  const gross = unitPrice * quantity;

  const pct =
    quantity >= 3 ? config.bundle3DiscountPct : quantity === 2 ? config.bundle2DiscountPct : 0;

  return Math.round((gross * (100 - pct)) / 100);
};

/**
 * Landed unit cost in whole tugriks: `(itemUsdCents + sharedShippingUsdCents) * fxRate / 100`.
 * Returns `null` when `weightGrams` is missing or non-positive (`SCARS.md` #6).
 */
export const landedUnitCostTugrik = (
  itemUsdCents: number,
  weightGrams: number | null,
  sharedShippingUsdCents: number,
  fxRate: number,
) => {
  if (weightGrams === null || weightGrams <= 0) return null;

  return Math.round(((itemUsdCents + sharedShippingUsdCents) * fxRate) / 100);
};
