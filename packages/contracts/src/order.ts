import * as Schema from "effect/Schema";

import { CustomerId, OrderEventId, OrderId, OrderNumber, PaymentId, ProductId } from "./ids.ts";

export const OrderStatus = Schema.Literals([
  "new",
  "paid",
  "ready_to_pack",
  "shipped",
  "delivered",
  "cancelled",
]);

export type OrderStatus = typeof OrderStatus.Type;

export const PaymentTerms = Schema.Literals(["prepay", "cod"]);

export type PaymentTerms = typeof PaymentTerms.Type;

export const OrderSource = Schema.Literals([
  "messenger_bot",
  "messenger_human",
  "web",
  "brand_site",
  "phone",
  "walk_in",
  "notebook",
]);

export type OrderSource = typeof OrderSource.Type;

export const Fulfillment = Schema.Literals(["courier", "pickup", "in_store"]);

export type Fulfillment = typeof Fulfillment.Type;

export const PaymentMethod = Schema.Literals(["qpay", "transfer", "cash"]);

export type PaymentMethod = typeof PaymentMethod.Type;

export const OrderEventType = Schema.Literals([
  "placed",
  "edited",
  "payment_recorded",
  "paid",
  "shipped",
  "delivered",
  "cancelled",
  "ready_to_pack",
]);

export type OrderEventType = typeof OrderEventType.Type;

export const StockMoveReason = Schema.Literals(["sale", "cancel", "edit", "receipt", "count"]);

export type StockMoveReason = typeof StockMoveReason.Type;

export const Tugrik = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

export const Phone = Schema.String.check(Schema.isPattern(/^[0-9]{8}$/u));

export const OrderLineInput = Schema.Struct({
  productId: ProductId,
  quantity: Schema.Int.check(Schema.isGreaterThan(0)),
  unitPrice: Schema.optional(Tugrik),
});

export const PlaceOrder = Schema.Struct({
  phone: Schema.optional(Phone),
  name: Schema.optional(Schema.String),
  address: Schema.optional(Schema.String),
  notes: Schema.optional(Schema.String),
  source: OrderSource,
  terms: PaymentTerms,
  fulfillment: Fulfillment,
  deliveryFee: Tugrik,
  lines: Schema.NonEmptyArray(OrderLineInput),
});

export type PlaceOrder = typeof PlaceOrder.Type;

export const EditOrder = Schema.Struct({
  orderId: OrderId,
  phone: Schema.optional(Phone),
  address: Schema.optional(Schema.String),
  notes: Schema.optional(Schema.String),
  deliveryFee: Schema.optional(Tugrik),
  lines: Schema.optional(Schema.NonEmptyArray(OrderLineInput)),
});

export type EditOrder = typeof EditOrder.Type;

export const RecordPayment = Schema.Struct({
  orderId: OrderId,
  amount: Schema.Int.check(Schema.makeFilter((amount: number) => amount !== 0)),
  method: PaymentMethod,
  paymentId: Schema.optional(PaymentId),
  providerRef: Schema.optional(Schema.String),
});

export type RecordPayment = typeof RecordPayment.Type;

export const ManualPayment = Schema.Struct({
  paymentId: PaymentId,
  orderId: OrderId,
  amount: RecordPayment.fields.amount,
  method: Schema.Literals(["cash", "transfer"]),
});

export type ManualPayment = typeof ManualPayment.Type;

export const OrderAction = Schema.Struct({ orderId: OrderId });

export const OrderQueue = Schema.Literals(["to_ship", "awaiting_payment", "owing"]);

export type OrderQueue = typeof OrderQueue.Type;

export const ListOrders = Schema.Struct({
  queue: Schema.optional(OrderQueue),
  status: Schema.optional(OrderStatus),
  today: Schema.optional(Schema.Boolean),

  phone: Schema.optional(Schema.String.check(Schema.isPattern(/^[0-9]{3,8}$/u))),
  number: Schema.optional(OrderNumber),
  limit: Schema.optional(
    Schema.Int.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(5000)),
  ),
  offset: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
});

export type ListOrders = typeof ListOrders.Type;

export const OrderLineView = Schema.Struct({
  productId: ProductId,
  name: Schema.String,
  brand: Schema.String,
  count: Schema.Int,
  image: Schema.NullOr(Schema.String),
  quantity: Schema.Int,
  unitPrice: Schema.Int,
});

export type OrderLineView = typeof OrderLineView.Type;

export const UnlinkedLine = Schema.Struct({
  name: Schema.String,
  quantity: Schema.Int,
  unitPrice: Schema.Int,
});

export type UnlinkedLine = typeof UnlinkedLine.Type;

export const OrderSummary = Schema.Struct({
  id: OrderId,
  number: OrderNumber,
  status: OrderStatus,
  terms: PaymentTerms,
  source: OrderSource,
  fulfillment: Fulfillment,
  total: Schema.Int,
  paid: Schema.Int,
  balance: Schema.Int,
  customerPhone: Schema.NullOr(Schema.String),
  address: Schema.NullOr(Schema.String),
  notes: Schema.NullOr(Schema.String),
  lines: Schema.Array(OrderLineView),
  unlinkedLines: Schema.Array(UnlinkedLine),
  createdAt: Schema.Date,
});

export type OrderSummary = typeof OrderSummary.Type;

export const OrderCounts = Schema.Struct({
  toShip: Schema.Int,
  awaitingPayment: Schema.Int,
  shipped: Schema.Int,
});

export type OrderCounts = typeof OrderCounts.Type;

const LineSnapshot = Schema.Struct({
  productId: ProductId,
  quantity: Schema.Int,
  unitPrice: Schema.Int,
});

const OrderSnapshot = Schema.Struct({
  lines: Schema.Array(LineSnapshot),
  deliveryFee: Schema.Int,
  total: Schema.Int,
});

export const OrderEventData = Schema.NullOr(
  Schema.Struct({
    paymentId: Schema.optional(PaymentId),
    amount: Schema.optional(Schema.Int),
    method: Schema.optional(PaymentMethod),
    before: Schema.optional(OrderSnapshot),
    after: Schema.optional(OrderSnapshot),
    legacyStatus: Schema.optional(Schema.String),
  }),
);

export type OrderEventData = typeof OrderEventData.Type;

export const OrderDetail = Schema.Struct({
  ...OrderSummary.fields,
  customerId: Schema.NullOr(CustomerId),
  deliveryFee: Schema.Int,
  tuUnanswered: Schema.Boolean,
  reopenable: Schema.Boolean,

  customerOrders: Schema.Int,
  payments: Schema.Array(
    Schema.Struct({
      id: PaymentId,
      amount: Schema.Int,
      method: PaymentMethod,
      actor: Schema.String,
      createdAt: Schema.Date,
    }),
  ),
  events: Schema.Array(
    Schema.Struct({
      id: OrderEventId,
      type: OrderEventType,
      actor: Schema.String,
      data: OrderEventData,
      createdAt: Schema.Date,
    }),
  ),
});

export type OrderDetail = typeof OrderDetail.Type;

export const Customer = Schema.Struct({
  id: CustomerId,
  phone: Schema.NullOr(Schema.String),
  name: Schema.NullOr(Schema.String),
  address: Schema.NullOr(Schema.String),
  orders: Schema.Int,
});

export type Customer = typeof Customer.Type;

export class CustomerNotFound extends Schema.TaggedError<
  CustomerNotFound,
  { readonly brand: unique symbol }
>()("CustomerNotFound", {
  phone: Phone,
}) {}

export class OrderNotFound extends Schema.TaggedError<
  OrderNotFound,
  { readonly brand: unique symbol }
>()("OrderNotFound", {
  orderId: OrderId,
}) {}

export class WrongOrderStatus extends Schema.TaggedError<
  WrongOrderStatus,
  { readonly brand: unique symbol }
>()("WrongOrderStatus", {
  orderId: OrderId,
  status: OrderStatus,
}) {}

export class InvalidOrder extends Schema.TaggedError<
  InvalidOrder,
  { readonly brand: unique symbol }
>()("InvalidOrder", {
  reason: Schema.Literals(["duplicate_line", "cod_not_allowed", "price_override"]),
}) {}

export class RefundExceedsPaid extends Schema.TaggedError<
  RefundExceedsPaid,
  { readonly brand: unique symbol }
>()("RefundExceedsPaid", { orderId: OrderId, paid: Tugrik }) {}

export class PaymentConflict extends Schema.TaggedError<
  PaymentConflict,
  { readonly brand: unique symbol }
>()("PaymentConflict", {
  providerRef: Schema.String,
}) {}
