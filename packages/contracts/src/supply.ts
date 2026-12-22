import * as Schema from "effect/Schema";

import { AmazonOrderNumber, ProductId } from "./ids.ts";

export const Day = Schema.String.check(Schema.isPattern(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/u));

export const SupplierOrderInput = Schema.Struct({
  number: AmazonOrderNumber,
  orderedOn: Day,
  totalCents: Schema.NullOr(Schema.Int),
  items: Schema.NonEmptyArray(
    Schema.Struct({
      asin: Schema.NonEmptyString,
      title: Schema.String,
      qty: Schema.Int.check(Schema.isGreaterThan(0)),
    }),
  ),
});

export type SupplierOrderInput = typeof SupplierOrderInput.Type;

export const BatchStatus = Schema.Literals(["ordered", "partly_arrived", "arrived"]);

export type BatchStatus = typeof BatchStatus.Type;

export const ShopProduct = Schema.Struct({
  id: ProductId,
  name: Schema.String,
  nameMn: Schema.String,
  brand: Schema.String,
  count: Schema.Int,
  image: Schema.NullOr(Schema.String),
  price: Schema.Int,
});

export type ShopProduct = typeof ShopProduct.Type;

export const Batch = Schema.Struct({
  from: Day,
  to: Day,
  orders: Schema.Int,
  products: Schema.Int,
  ordered: Schema.Int,
  received: Schema.Int,
  open: Schema.Int,
  status: BatchStatus,
  photos: Schema.Array(ShopProduct),
});

export type Batch = typeof Batch.Type;

export const BatchProduct = Schema.Struct({
  product: Schema.NullOr(ShopProduct),
  asin: Schema.String,
  title: Schema.String,
  ordered: Schema.Int,
  expected: Schema.Int,
  received: Schema.Int,
  unitCostCents: Schema.NullOr(Schema.Int),
  suggestedPrice: Schema.NullOr(Schema.Int),
  weightGrams: Schema.NullOr(Schema.Int),
  expiryDate: Schema.NullOr(Day),
  quarantinedQty: Schema.Int,
  landedCostTugrik: Schema.NullOr(Schema.Int),
});

export type BatchProduct = typeof BatchProduct.Type;

export const BatchDetail = Schema.Struct({
  from: Day,
  to: Day,
  fxRate: Schema.NullOr(Schema.Int),
  shippingUsdCents: Schema.NullOr(Schema.Int),
  products: Schema.Array(BatchProduct),
});

export const ReceiveBatch = Schema.Struct({
  productId: ProductId,
  batch: Day,
  received: Schema.Int.check(Schema.isGreaterThan(0)),
  expiryDate: Schema.optional(Schema.NullOr(Day)),
  quarantinedQty: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
  weightGrams: Schema.optional(Schema.Int.check(Schema.isGreaterThan(0))),
  fxRate: Schema.optional(Schema.Int.check(Schema.isGreaterThan(0))),
  shippingUsdCents: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
});

export type ReceiveBatch = typeof ReceiveBatch.Type;

export const CloseBatch = Schema.Struct({ productId: ProductId, batch: Day });

export type CloseBatch = typeof CloseBatch.Type;

export class BatchNotFound extends Schema.TaggedError<
  BatchNotFound,
  { readonly brand: unique symbol }
>()("BatchNotFound", {
  batch: Day,
}) {}

export class NothingOpen extends Schema.TaggedError<
  NothingOpen,
  { readonly brand: unique symbol }
>()("NothingOpen", {
  productId: ProductId,
}) {}
