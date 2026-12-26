import * as Schema from "effect/Schema";
import { CustomerId, OrderId, OrderNumber, ProductId, LegacyOrderLineId } from "./ids.ts";
import {
  Fulfillment,
  OrderNotFound,
  OrderSource,
  OrderStatus,
  PaymentTerms,
  Phone,
  Tugrik,
  WrongOrderStatus,
} from "./order.ts";
import { DeliveryZone, OrderUnpaidForTu, TuZoneNotConfigured } from "./delivery.ts";

export class InvalidPackingQuantity extends Schema.TaggedError<
  InvalidPackingQuantity,
  { readonly brand: unique symbol }
>()("InvalidPackingQuantity", {
  orderId: OrderId,
  productId: ProductId,
  quantity: Schema.Int,
}) {}

export class IncompletePackingLines extends Schema.TaggedError<
  IncompletePackingLines,
  { readonly brand: unique symbol }
>()("IncompletePackingLines", { orderId: OrderId }) {}

export const TuDispatchRefused = Schema.Struct({
  orderId: OrderId,
  status: Schema.Literal("refused"),
  reason: Schema.Union([
    OrderNotFound,
    WrongOrderStatus,
    OrderUnpaidForTu,
    TuZoneNotConfigured,
    IncompletePackingLines,
  ]),
});

export type TuDispatchRefused = typeof TuDispatchRefused.Type;

export const StoreConfigView = Schema.Struct({
  deliveryFee: Tugrik,
  cutoffHourUb: Schema.Int,
  cutoffMinuteUb: Schema.Int,
  khanAccount: Schema.NonEmptyString,
  khanAccountFull: Schema.NullOr(Schema.String),
  khanAccountName: Schema.NullOr(Schema.String),
  bundle2DiscountPct: Schema.Int,
  bundle3DiscountPct: Schema.Int,
  autoCancelPrepayHours: Schema.Int,
  smsWindowBeforeDays: Schema.Int,
  smsWindowAfterMinutes: Schema.Int,
});

export type StoreConfigView = typeof StoreConfigView.Type;

export const ShopConfigView = Schema.Struct({
  ...StoreConfigView.fields,
  chatDeliveryFee: Tugrik,
});

export const WaitlistSubscribeInput = Schema.Struct({ productId: ProductId, phone: Phone });

export type WaitlistSubscribeInput = typeof WaitlistSubscribeInput.Type;

export const SetPackingTick = Schema.Struct({
  orderId: OrderId,
  productId: ProductId,
  pickedQty: Schema.Int,
  bagged: Schema.Boolean,
});

export type SetPackingTick = typeof SetPackingTick.Type;

export const FlagPackingShortage = Schema.Struct({
  orderId: OrderId,
  productId: ProductId,
  shortageQty: Schema.Int,
});

export type FlagPackingShortage = typeof FlagPackingShortage.Type;

export const PackingTick = Schema.Struct({
  ...SetPackingTick.fields,
  shortageFlaggedAt: Schema.NullOr(Schema.Date),
  shortageQty: Schema.NullOr(Schema.Int),
  actor: Schema.String,
  updatedAt: Schema.Date,
});

export const ReadyToPack = Schema.Struct({
  orderId: OrderId,
  status: Schema.Literal("ready_to_pack"),
  stockDeducted: Schema.Boolean,
  idempotent: Schema.Boolean,
});

export const PackingQueueResponse = Schema.Struct({
  config: StoreConfigView,
  orders: Schema.Array(
    Schema.Struct({
      id: OrderId,
      number: OrderNumber,
      customerId: Schema.NullOr(CustomerId),
      customerPhone: Schema.NullOr(Schema.String),
      status: OrderStatus,
      source: OrderSource,
      terms: PaymentTerms,
      fulfillment: Fulfillment,
      deliveryFee: Tugrik,
      total: Schema.Int,
      balance: Schema.Int,
      address: Schema.NullOr(Schema.String),
      notes: Schema.NullOr(Schema.String),
      deliveryZone: Schema.NullOr(DeliveryZone),
      aimagName: Schema.NullOr(Schema.String),
      createdAt: Schema.Date,
      stockDeductedAt: Schema.NullOr(Schema.Date),
      legacyNumber: Schema.NullOr(Schema.String),
      lines: Schema.Array(
        Schema.Struct({
          orderId: OrderId,
          productId: ProductId,
          quantity: Schema.Int,
          unitPrice: Tugrik,
          name: Schema.String,
          nameMn: Schema.String,
          count: Schema.Int,
          images: Schema.Array(Schema.String),
          stock: Schema.NullOr(Schema.Int),
          tick: Schema.NullOr(PackingTick),
        }),
      ),
      unresolvedLegacyLines: Schema.Array(
        Schema.Struct({
          id: LegacyOrderLineId,
          legacySlug: Schema.String,
          quantity: Schema.Int,
          unitPrice: Tugrik,
        }),
      ),
    }),
  ),
});

export type PackingQueueResponse = typeof PackingQueueResponse.Type;
