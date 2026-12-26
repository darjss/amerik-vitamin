import * as Schema from "effect/Schema";

import { DeliveryZone } from "./delivery.ts";
import {
  BrandId,
  CategoryId,
  OrderId,
  OrderKey,
  OrderNumber,
  ProductId,
  QPayInvoiceId,
  SearchVisitorId,
} from "./ids.ts";
import { Fulfillment, OrderStatus, PaymentTerms, Phone, Tugrik } from "./order.ts";
import { StoreConfigView } from "./packing.ts";
import { ProductForm, ProductLabel } from "./product.ts";

export const StoreProductCard = Schema.Struct({
  id: ProductId,
  slug: Schema.String,
  brandId: BrandId,
  brandName: Schema.String,
  brandSlug: Schema.String,
  categoryId: CategoryId,
  categoryName: Schema.String,
  categorySlug: Schema.String,
  line: Schema.String,
  name: Schema.String,
  nameMn: Schema.String,
  potency: Schema.NullOr(Schema.String),
  form: ProductForm,
  count: Schema.Int,
  price: Schema.Int,
  stock: Schema.NullOr(Schema.Int),
  images: Schema.Array(Schema.String),
  flavor: Schema.NullOr(Schema.String),
  base: Schema.NullOr(Schema.String),
  servingSize: Schema.NullOr(Schema.Int),
  servings: Schema.NullOr(Schema.Int),
  dailyUnits: Schema.NullOr(Schema.Int),
  sold30: Schema.Int,
});

export type StoreProductCard = typeof StoreProductCard.Type;

export const StoreProductDetail = Schema.Struct({
  ...StoreProductCard.fields,
  description: Schema.NullOr(Schema.String),
  gtin: Schema.NullOr(Schema.String),
  label: Schema.NullOr(ProductLabel),
});

export type StoreProductDetail = typeof StoreProductDetail.Type;

export const StoreBrand = Schema.Struct({
  id: BrandId,
  name: Schema.String,
  slug: Schema.String,
  logo: Schema.NullOr(Schema.String),
});

export type StoreBrand = typeof StoreBrand.Type;

export const StoreCategory = Schema.Struct({
  id: CategoryId,
  name: Schema.String,
  slug: Schema.String,
  position: Schema.Int,
});

export type StoreCategory = typeof StoreCategory.Type;

export const LogStoreSearch = Schema.Struct({
  query: Schema.String,
  visitorId: SearchVisitorId,
});

export type LogStoreSearch = typeof LogStoreSearch.Type;

export const StoreProductTwin = Schema.Struct({
  productId: ProductId,
  twinProductId: ProductId,
});

export type StoreProductTwin = typeof StoreProductTwin.Type;

export const StoreCatalog = Schema.Struct({
  products: Schema.Array(StoreProductCard),
  brands: Schema.Array(StoreBrand),
  categories: Schema.Array(StoreCategory),
  twins: Schema.Array(StoreProductTwin),
  storeConfig: StoreConfigView,
});

export type StoreCatalog = typeof StoreCatalog.Type;

export class StoreProductNotFound extends Schema.TaggedError<
  StoreProductNotFound,
  { readonly brand: unique symbol }
>()("StoreProductNotFound", { slug: Schema.String }) {}

export const StoreProductLookup = Schema.Union([
  Schema.TaggedStruct("Product", {
    product: StoreProductDetail,
    twins: Schema.Array(StoreProductCard),
    storeConfig: StoreConfigView,
  }),
  Schema.TaggedStruct("Redirect", { targetSlug: Schema.String }),
]);

export type StoreProductLookup = typeof StoreProductLookup.Type;

export const StoreOrderLineInput = Schema.Struct({
  productId: ProductId,
  quantity: Schema.Int.check(Schema.isGreaterThan(0)),
});

export const PlaceStoreOrder = Schema.Struct({
  phone: Phone,
  name: Schema.optional(Schema.String),
  fulfillment: Fulfillment,
  address: Schema.optional(Schema.String),
  notes: Schema.optional(Schema.String),
  deliveryZone: Schema.optional(DeliveryZone),
  lines: Schema.NonEmptyArray(StoreOrderLineInput),
  orderKey: Schema.optional(OrderKey),
  expectedTotal: Schema.optional(Tugrik),
});

export type PlaceStoreOrder = typeof PlaceStoreOrder.Type;

export const BasketProduct = Schema.Struct({
  id: ProductId,
  slug: Schema.String,
  nameMn: Schema.String,
  brandName: Schema.String,
  price: Schema.Int,
  stock: Schema.NullOr(Schema.Int),
  images: Schema.Array(Schema.String),
});

export type BasketProduct = typeof BasketProduct.Type;

export const SHOPPER_IP_HEADER = "x-shopper-ip";

export const FindOrder = Schema.Struct({
  number: Schema.String.check(Schema.isPattern(/^[0-9A-Za-z]{1,12}$/u)),
  phone: Phone,
});

export type FindOrder = typeof FindOrder.Type;

export class InsufficientStock extends Schema.TaggedError<
  InsufficientStock,
  { readonly brand: unique symbol }
>()("InsufficientStock", {
  productId: ProductId,
  nameMn: Schema.String,
  available: Schema.Int,
}) {}

export class PriceChanged extends Schema.TaggedError<
  PriceChanged,
  { readonly brand: unique symbol }
>()("PriceChanged", { total: Tugrik }) {}

export const PlaceStoreOrderResult = Schema.Struct({
  orderId: OrderId,
  number: OrderNumber,
  total: Schema.Int,
  deliveryFee: Schema.Int,
  discountTotal: Schema.optional(Schema.Int),
  paymentCode: Schema.String,
  trackingToken: Schema.String,
  expiresAt: Schema.NullOr(Schema.String),
});

export type PlaceStoreOrderResult = typeof PlaceStoreOrderResult.Type;

export const ResolvedPaymentLink = Schema.Struct({
  code: Schema.String,
  trackingToken: Schema.String,
  expiresAt: Schema.NullOr(Schema.String),
  order: Schema.Struct({
    id: OrderId,
    number: OrderNumber,
    status: OrderStatus,
    terms: PaymentTerms,
    fulfillment: Fulfillment,
    deliveryFee: Schema.Int,
    total: Schema.Int,
    paid: Schema.Int,
    balance: Schema.Int,
    lines: Schema.Array(
      Schema.Struct({
        productId: ProductId,
        name: Schema.String,
        nameMn: Schema.String,
        quantity: Schema.Int,
        unitPrice: Schema.Int,
      }),
    ),
  }),
  invoices: Schema.Array(
    Schema.Struct({
      id: QPayInvoiceId,
      amount: Schema.Int,
      createdAt: Schema.String,
    }),
  ),
  storeConfig: Schema.Struct({
    khanAccount: Schema.String,
    khanAccountFull: Schema.NullOr(Schema.String),
    khanAccountName: Schema.NullOr(Schema.String),
    deliveryFee: Schema.Int,
    cutoffHourUb: Schema.Int,
    cutoffMinuteUb: Schema.Int,
  }),
});

export type ResolvedPaymentLink = typeof ResolvedPaymentLink.Type;

export const QPayInvoiceView = Schema.Struct({
  invoiceId: QPayInvoiceId,
  amount: Schema.Int,
  qrText: Schema.String,
  qrImage: Schema.String,
  urls: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      description: Schema.String,
      link: Schema.String,
      logo: Schema.String,
    }),
  ),
});

export type QPayInvoiceView = typeof QPayInvoiceView.Type;

export const ResolvedOrderTracking = Schema.Struct({
  token: Schema.String,
  expiresAt: Schema.String,
  paymentCode: Schema.NullOr(Schema.String),
  order: ResolvedPaymentLink.fields.order,
  storeConfig: ResolvedPaymentLink.fields.storeConfig,
});

export type ResolvedOrderTracking = typeof ResolvedOrderTracking.Type;
