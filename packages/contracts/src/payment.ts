import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import {
  BankTransactionId,
  KhanBankCreditId,
  OrderId,
  PaymentLinkId,
  QPayInvoiceId,
} from "./ids.ts";
import { Tugrik } from "./order.ts";

export const AssignTransfer = Schema.Struct({
  transferId: BankTransactionId,
  orderId: OrderId,
});

export type AssignTransfer = typeof AssignTransfer.Type;

export class NothingOwed extends Schema.TaggedError<
  NothingOwed,
  { readonly brand: unique symbol }
>()("NothingOwed", {
  orderId: OrderId,
}) {}

export class QPayUnavailable extends Schema.TaggedError<
  QPayUnavailable,
  { readonly brand: unique symbol }
>()("QPayUnavailable", {}) {}

export class TransferUnavailable extends Schema.TaggedError<
  TransferUnavailable,
  { readonly brand: unique symbol }
>()("TransferUnavailable", { transferId: BankTransactionId }) {}

export class KhanCreditUnavailable extends Schema.TaggedError<
  KhanCreditUnavailable,
  { readonly brand: unique symbol }
>()("KhanCreditUnavailable", { creditId: KhanBankCreditId }) {}

export class PaymentLinkNotFound extends Schema.TaggedError<
  PaymentLinkNotFound,
  { readonly brand: unique symbol }
>()("PaymentLinkNotFound", { code: Schema.String }) {}

export class PaymentLinkExpired extends Schema.TaggedError<
  PaymentLinkExpired,
  { readonly brand: unique symbol }
>()("PaymentLinkExpired", { paid: Tugrik }) {}

export class OrderAlreadySettled extends Schema.TaggedError<
  OrderAlreadySettled,
  { readonly brand: unique symbol }
>()("OrderAlreadySettled", { orderId: OrderId }) {}

export class TrackingNotFound extends Schema.TaggedError<
  TrackingNotFound,
  { readonly brand: unique symbol }
>()("TrackingNotFound", {}) {}

export class TooManyTries extends Schema.TaggedError<
  TooManyTries,
  { readonly brand: unique symbol }
>()("TooManyTries", {}) {}

export const KhanSmsIncoming = Schema.Struct({
  text: Schema.NonEmptyString,
  happenedAt: Schema.optional(Schema.String).pipe(Schema.catchDecoding(() => Effect.succeedNone)),
});

export type KhanSmsIncoming = typeof KhanSmsIncoming.Type;

export const DeviceHeartbeatIncoming = Schema.Struct({
  deviceKey: Schema.optional(Schema.NonEmptyString),
  batteryPct: Schema.optional(Schema.Number),
  appVersion: Schema.optional(Schema.String),
});

export type DeviceHeartbeatIncoming = typeof DeviceHeartbeatIncoming.Type;

export const KhanCreditSummary = Schema.Struct({
  id: KhanBankCreditId,
  amount: Schema.Int,
  account: Schema.String,
  senderName: Schema.NullOr(Schema.String),
  description: Schema.String,
  happenedAt: Schema.Date,
  receivedAt: Schema.Date,
});

export type KhanCreditSummary = typeof KhanCreditSummary.Type;

export const PaymentLinkView = Schema.Struct({
  id: PaymentLinkId,
  code: Schema.NonEmptyString,
  expiresAt: Schema.NullOr(Schema.Date),
});

export type PaymentLinkView = typeof PaymentLinkView.Type;

export const QPayInvoiceResult = Schema.Struct({
  invoice_id: QPayInvoiceId,
  qr_text: Schema.String,
  qr_image: Schema.String,
  qPay_shortUrl: Schema.String,
  urls: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      description: Schema.String,
      logo: Schema.String,
      link: Schema.String,
    }),
  ),
});

const Amount = Schema.NumberFromString.check(Schema.isInt());

export const QPayPaymentStatus = Schema.Struct({
  count: Schema.Number,
  rows: Schema.Array(
    Schema.Struct({
      payment_id: Schema.NonEmptyString,
      payment_status: Schema.String,
      payment_amount: Amount,
      payment_currency: Schema.String,
    }),
  ),
});
