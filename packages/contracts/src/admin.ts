import * as Schema from "effect/Schema";

import {
  BrandId,
  CategoryId,
  CustomerId,
  OrderId,
  OrderNumber,
  ProductId,
  RestockWaitlistId,
} from "./ids.ts";
import { OrderStatus } from "./order.ts";

const Trimmed = Schema.String.check(Schema.isTrimmed(), Schema.isMinLength(1));

export const CustomerListInput = Schema.Struct({
  query: Schema.optional(Schema.String),
  limit: Schema.optional(
    Schema.Int.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(200)),
  ),
  offset: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
});

export type CustomerListInput = typeof CustomerListInput.Type;

export const CustomerSummary = Schema.Struct({
  id: CustomerId,
  phone: Schema.NullOr(Schema.String),
  name: Schema.NullOr(Schema.String),
  address: Schema.NullOr(Schema.String),
  orderCount: Schema.Int,
  totalSpent: Schema.Int,
  lastOrderAt: Schema.NullOr(Schema.Date),
});

export type CustomerSummary = typeof CustomerSummary.Type;

export const CustomerOrderRow = Schema.Struct({
  id: OrderId,
  number: OrderNumber,
  status: OrderStatus,
  total: Schema.Int,
  createdAt: Schema.Date,
});

export type CustomerOrderRow = typeof CustomerOrderRow.Type;

export const CustomerDetail = Schema.Struct({
  id: CustomerId,
  phone: Schema.NullOr(Schema.String),
  name: Schema.NullOr(Schema.String),
  address: Schema.NullOr(Schema.String),
  orderCount: Schema.Int,
  totalSpent: Schema.Int,
  lastOrderAt: Schema.NullOr(Schema.Date),
  orders: Schema.Array(CustomerOrderRow),
});

export type CustomerDetail = typeof CustomerDetail.Type;

export class CustomerIdNotFound extends Schema.TaggedError<
  CustomerIdNotFound,
  { readonly brand: unique symbol }
>()("CustomerIdNotFound", { customerId: CustomerId }) {}

export class InvalidSlug extends Schema.TaggedError<
  InvalidSlug,
  { readonly brand: unique symbol }
>()("InvalidSlug", { value: Schema.String }) {}

export const BrandRow = Schema.Struct({
  id: BrandId,
  name: Schema.String,
  slug: Schema.String,
  logo: Schema.NullOr(Schema.String),
  productCount: Schema.Int,
});

export type BrandRow = typeof BrandRow.Type;

export const SaveBrand = Schema.Struct({
  id: Schema.optional(BrandId),
  name: Trimmed,
  slug: Schema.optional(Schema.String),
  logo: Schema.NullOr(Schema.String),
});

export type SaveBrand = typeof SaveBrand.Type;

export const CategoryRow = Schema.Struct({
  id: CategoryId,
  name: Schema.String,
  slug: Schema.String,
  position: Schema.Int,
  productCount: Schema.Int,
});

export type CategoryRow = typeof CategoryRow.Type;

export const SaveCategory = Schema.Struct({
  id: Schema.optional(CategoryId),
  name: Trimmed,
  slug: Schema.optional(Schema.String),
  position: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});

export type SaveCategory = typeof SaveCategory.Type;

export const WaitlistFilter = Schema.Literals(["active", "notified", "all"]);

export type WaitlistFilter = typeof WaitlistFilter.Type;

export const RestockWaitlistRow = Schema.Struct({
  id: RestockWaitlistId,
  productId: ProductId,
  productName: Schema.String,
  productNameMn: Schema.String,
  brandName: Schema.String,
  stock: Schema.NullOr(Schema.Int),
  channel: Schema.String,
  contact: Schema.String,
  createdAt: Schema.Date,
  notifiedAt: Schema.NullOr(Schema.Date),
});

export type RestockWaitlistRow = typeof RestockWaitlistRow.Type;

export const ListRestockWaitlist = Schema.Struct({
  filter: Schema.optional(WaitlistFilter),
});

export type ListRestockWaitlist = typeof ListRestockWaitlist.Type;
