import * as Schema from "effect/Schema";
import { DeliveryDispatchId, OrderId, OrderNumber, PaymentId } from "./ids.ts";
import { OrderStatus } from "./order.ts";

export const DeliveryZone = Schema.Literals(["green", "yellow", "red", "aimag"]);

export type DeliveryZone = typeof DeliveryZone.Type;

export class CodOrderNotAllowedForTu extends Schema.TaggedError<
  CodOrderNotAllowedForTu,
  { readonly brand: unique symbol }
>()("CodOrderNotAllowedForTu", {
  orderId: OrderId,
  orderNumber: OrderNumber,
}) {}

export class OrderUnpaidForTu extends Schema.TaggedError<
  OrderUnpaidForTu,
  { readonly brand: unique symbol }
>()("OrderUnpaidForTu", {
  orderId: OrderId,
  orderNumber: OrderNumber,
  owed: Schema.Int,
}) {}

export class InvalidTuWebhookSignature extends Schema.TaggedError<
  InvalidTuWebhookSignature,
  { readonly brand: unique symbol }
>()("InvalidTuWebhookSignature", {
  reason: Schema.String,
}) {}

export class TuWebhookTimestampExpired extends Schema.TaggedError<
  TuWebhookTimestampExpired,
  { readonly brand: unique symbol }
>()("TuWebhookTimestampExpired", {
  timestampHeader: Schema.String,
}) {}

export class TuOrderNotFound extends Schema.TaggedError<
  TuOrderNotFound,
  { readonly brand: unique symbol }
>()("TuOrderNotFound", {
  reference: Schema.String,
}) {}

export const TuDispatchRequest = Schema.Struct({
  externalOrderNumber: Schema.TemplateLiteral([Schema.Literal("AU-"), Schema.Number]),
  fingerprint: Schema.NonEmptyString,
  address: Schema.String,
  phone: Schema.String,
  zone: DeliveryZone,

  getMoney: Schema.Literal(0),
  note: Schema.optional(Schema.String),
});

export type TuDispatchRequest = typeof TuDispatchRequest.Type;

export const TuExternalId = Schema.NonEmptyString.pipe(Schema.brand("TuExternalId"));

export type TuExternalId = typeof TuExternalId.Type;

export const TuWebhookPayload = Schema.Struct({
  orderNumber: Schema.String,
  orderId: Schema.optional(Schema.Int),
  status: Schema.Literals([
    "awaiting_delivery",
    "on_transit",
    "picked_up",
    "delivered",
    "cancelled",
  ]),
  externalId: Schema.optional(Schema.String),
  note: Schema.optional(Schema.String),
});

export type TuWebhookPayload = typeof TuWebhookPayload.Type;

export class InvalidCourierCashAmount extends Schema.TaggedError<
  InvalidCourierCashAmount,
  { readonly brand: unique symbol }
>()("InvalidCourierCashAmount", {
  orderId: OrderId,
  amount: Schema.Int,
}) {}

export class TuDeliveryUnavailable extends Schema.TaggedError<
  TuDeliveryUnavailable,
  { readonly brand: unique symbol }
>()("TuDeliveryUnavailable", {}) {}

export class TuZoneNotConfigured extends Schema.TaggedError<
  TuZoneNotConfigured,
  { readonly brand: unique symbol }
>()("TuZoneNotConfigured", {
  zone: DeliveryZone,
}) {}

export const CourierHandoff = Schema.Struct({
  orderId: OrderId,
  dispatchId: DeliveryDispatchId,
  getMoney: Schema.Int,
  idempotent: Schema.Boolean,
});

export const TuDispatchResult = Schema.Struct({
  ...CourierHandoff.fields,
  orderNumber: OrderNumber,
  zone: DeliveryZone,
  externalId: Schema.NullOr(TuExternalId),
  getMoney: Schema.Literal(0),
  status: Schema.Literals([
    "pending",
    "dispatched",
    "awaiting_delivery",
    "picked_up",
    "on_transit",
    "delivered",
    "cancelled",
  ]),
});

export type TuDispatchResult = typeof TuDispatchResult.Type;

export const CollectCourierCash = Schema.Struct({
  orderId: OrderId,
  amount: Schema.Int,
  providerRef: Schema.optional(Schema.NonEmptyString),
});

export type CollectCourierCash = typeof CollectCourierCash.Type;

export const CourierCashResult = Schema.Struct({
  paymentId: PaymentId,
  status: OrderStatus,
  paid: Schema.Int,
  balance: Schema.Int,
  idempotent: Schema.Boolean,
});

export class TelegramUnavailable extends Schema.TaggedError<
  TelegramUnavailable,
  { readonly brand: unique symbol }
>()("TelegramUnavailable", { status: Schema.optional(Schema.Int) }) {}

export class WeSendUnavailable extends Schema.TaggedError<
  WeSendUnavailable,
  { readonly brand: unique symbol }
>()("WeSendUnavailable", { status: Schema.optional(Schema.Int) }) {}

export class MetaCapiUnavailable extends Schema.TaggedError<
  MetaCapiUnavailable,
  { readonly brand: unique symbol }
>()("MetaCapiUnavailable", { status: Schema.optional(Schema.Int) }) {}
