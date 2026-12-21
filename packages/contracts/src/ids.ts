import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Model from "effect/schema/Model";

/**
 * A UUIDv7 branded per table, so a `ProductId` never passes where an
 * `OrderId` is wanted. The brand exists only in types: at runtime every id is
 * the same shape. A struct field of this schema generates its id when
 * `makeEffect` gets none, with the time from Effect's `Clock`.
 */
const uuidV7 = <const Brand extends string>(brand: Parameters<typeof Schema.brand<Brand>>[0]) =>
  Model.UuidV7WithGenerate(Schema.String.check(Schema.isUUID(7)).pipe(Schema.brand<Brand>(brand)));

/** A fresh id of one kind for an insert: `yield* newId(OrderId)`. */
export const newId = <Brand extends string>(
  id: Schema.withConstructorDefault<Schema.brand<Schema.String, Brand>>,
) =>
  Schema.Struct({ id })
    .makeEffect({})
    .pipe(
      Effect.map((row) => row.id),
      Effect.orDie,
    );

export const ProductId = uuidV7("ProductId");

export type ProductId = typeof ProductId.Type;

export const BrandId = uuidV7("BrandId");

export type BrandId = typeof BrandId.Type;

export const CategoryId = uuidV7("CategoryId");

export type CategoryId = typeof CategoryId.Type;

export const CustomerId = uuidV7("CustomerId");

export type CustomerId = typeof CustomerId.Type;

export const OrderId = uuidV7("OrderId");

export type OrderId = typeof OrderId.Type;

export const PaymentId = uuidV7("PaymentId");

export type PaymentId = typeof PaymentId.Type;

export const StockMoveId = uuidV7("StockMoveId");

export type StockMoveId = typeof StockMoveId.Type;

export const OrderEventId = uuidV7("OrderEventId");

export type OrderEventId = typeof OrderEventId.Type;

export const BankTransactionId = uuidV7("BankTransactionId");

export type BankTransactionId = typeof BankTransactionId.Type;

export const OutboxId = uuidV7("OutboxId");

export type OutboxId = typeof OutboxId.Type;

export const SupplierOrderId = uuidV7("SupplierOrderId");

export type SupplierOrderId = typeof SupplierOrderId.Type;

export const KhanBankCreditId = uuidV7("KhanBankCreditId");

export type KhanBankCreditId = typeof KhanBankCreditId.Type;

export const DeliveryDispatchId = uuidV7("DeliveryDispatchId");

export type DeliveryDispatchId = typeof DeliveryDispatchId.Type;

export const PaymentLinkId = uuidV7("PaymentLinkId");

export type PaymentLinkId = typeof PaymentLinkId.Type;

export const BundleId = uuidV7("BundleId");

export type BundleId = typeof BundleId.Type;

export const RestockWaitlistId = uuidV7("RestockWaitlistId");

export type RestockWaitlistId = typeof RestockWaitlistId.Type;

export const LegacyOrderLineId = uuidV7("LegacyOrderLineId");

export type LegacyOrderLineId = typeof LegacyOrderLineId.Type;

export const AdSpendDailyId = uuidV7("AdSpendDailyId");

export type AdSpendDailyId = typeof AdSpendDailyId.Type;

export const MessengerIdentityId = uuidV7("MessengerIdentityId");

export type MessengerIdentityId = typeof MessengerIdentityId.Type;

/** Amazon's number for one of our orders, `114-2194147-0284238`. */
export const AmazonOrderNumber = Schema.String.check(
  Schema.isPattern(/^[0-9]{3}-[0-9]{7}-[0-9]{7}$/u),
).pipe(Schema.brand("AmazonOrderNumber"));

export type AmazonOrderNumber = typeof AmazonOrderNumber.Type;

/** QPay's id for an invoice we created. */
export const QPayInvoiceId = Schema.NonEmptyString.pipe(Schema.brand("QPayInvoiceId"));

export type QPayInvoiceId = typeof QPayInvoiceId.Type;

/** A dashboard user. better-auth makes it, a UUIDv4 (apps/api/src/auth.ts). */
export const UserId = Schema.String.check(Schema.isUUID(4)).pipe(Schema.brand("UserId"));

export type UserId = typeof UserId.Type;

/** The digits a person says for an order, `#10234`. Postgres assigns them. */
export const OrderNumber = Schema.Int.check(Schema.isGreaterThan(0)).pipe(
  Schema.brand("OrderNumber"),
);

export type OrderNumber = typeof OrderNumber.Type;
