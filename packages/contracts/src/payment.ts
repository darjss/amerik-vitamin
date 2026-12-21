import * as Schema from "effect/Schema";

import { BankTransactionId, KhanBankCreditId, OrderId } from "./ids.ts";

/** Mom gives an unmatched Khaan transfer to an order by hand. */
export const AssignTransfer = Schema.Struct({
  transferId: BankTransactionId,
  orderId: OrderId,
});

export type AssignTransfer = typeof AssignTransfer.Type;

/** The order's balance is zero or below, so there is nothing to invoice. */
export class NothingOwed extends Schema.TaggedError<
  NothingOwed,
  { readonly brand: unique symbol }
>()("NothingOwed", {
  orderId: OrderId,
}) {}

/** QPay didn't answer, or answered something we couldn't read. Offer a bank transfer instead. */
export class QPayUnavailable extends Schema.TaggedError<
  QPayUnavailable,
  { readonly brand: unique symbol }
>()("QPayUnavailable", {}) {}

/** The transfer doesn't exist, or it already belongs to a payment. */
export class TransferUnavailable extends Schema.TaggedError<
  TransferUnavailable,
  { readonly brand: unique symbol }
>()("TransferUnavailable", { transferId: BankTransactionId }) {}

/** The Khan Bank SMS credit doesn't exist, or it is already attached to a payment. */
export class KhanCreditUnavailable extends Schema.TaggedError<
  KhanCreditUnavailable,
  { readonly brand: unique symbol }
>()("KhanCreditUnavailable", { creditId: KhanBankCreditId }) {}

/** The payment link code does not exist or has expired. */
export class PaymentLinkNotFound extends Schema.TaggedError<
  PaymentLinkNotFound,
  { readonly brand: unique symbol }
>()("PaymentLinkNotFound", { code: Schema.String }) {}

/** Incoming payload forwarded from the Khan Bank SMS iPhone Shortcut. */
export const KhanSmsIncoming = Schema.Struct({
  rawSms: Schema.NonEmptyString,
  happenedAt: Schema.optional(Schema.String),
});

export type KhanSmsIncoming = typeof KhanSmsIncoming.Type;

/** Heartbeat ping sent by the SMS-forwarding iPhone Shortcut. */
export const DeviceHeartbeatIncoming = Schema.Struct({
  deviceKey: Schema.optional(Schema.NonEmptyString),
  batteryPct: Schema.optional(Schema.Number),
  appVersion: Schema.optional(Schema.String),
});

export type DeviceHeartbeatIncoming = typeof DeviceHeartbeatIncoming.Type;
