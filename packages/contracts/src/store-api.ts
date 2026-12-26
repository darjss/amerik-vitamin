import * as Schema from "effect/Schema";
import * as Rpc from "effect/rpc/Rpc";
import * as RpcGroup from "effect/rpc/RpcGroup";

import { StoreConfigView, WaitlistSubscribeInput } from "./packing.ts";
import {
  OrderAlreadySettled,
  PaymentLinkExpired,
  PaymentLinkNotFound,
  QPayUnavailable,
  TrackingNotFound,
} from "./payment.ts";
import { InvalidOrder, WrongOrderStatus } from "./order.ts";
import { ProductUnavailable } from "./product.ts";
import {
  InsufficientStock,
  LogStoreSearch,
  PlaceStoreOrder,
  PlaceStoreOrderResult,
  PriceChanged,
  QPayInvoiceView,
  ResolvedOrderTracking,
  ResolvedPaymentLink,
  StoreCatalog,
  StorePageChange,
  StoreProductCard,
  StoreProductLookup,
  StoreProductNotFound,
} from "./storefront.ts";

export class DatabaseUnavailable extends Schema.TaggedError<
  DatabaseUnavailable,
  { readonly brand: unique symbol }
>()("DatabaseUnavailable", {}) {}

export const StoreApi = RpcGroup.make(
  Rpc.make("storeConfig", { success: StoreConfigView }),
  Rpc.make("subscribeRestockWaitlist", {
    payload: WaitlistSubscribeInput,
    error: ProductUnavailable,
  }),
  Rpc.make("listStoreCatalog", { success: StoreCatalog }),
  Rpc.make("listStorePageChanges", { success: Schema.Array(StorePageChange) }),
  Rpc.make("getStoreProduct", {
    payload: { slug: Schema.String },
    success: StoreProductLookup,
    error: StoreProductNotFound,
  }),
  Rpc.make("searchStoreProducts", {
    payload: { query: Schema.String },
    success: Schema.Array(StoreProductCard),
  }),
  Rpc.make("logStoreSearch", { payload: LogStoreSearch }),
  Rpc.make("placeStoreOrder", {
    payload: PlaceStoreOrder,
    success: PlaceStoreOrderResult,
    error: Schema.Union([InvalidOrder, ProductUnavailable, InsufficientStock, PriceChanged]),
  }),
  Rpc.make("resolvePaymentLink", {
    payload: { code: Schema.String },
    success: ResolvedPaymentLink,
    error: Schema.Union([PaymentLinkNotFound, PaymentLinkExpired]),
  }),
  Rpc.make("resolveOrderTracking", {
    payload: { token: Schema.String },
    success: ResolvedOrderTracking,
    error: TrackingNotFound,
  }),
  Rpc.make("createQPayForLink", {
    payload: { code: Schema.String },
    success: QPayInvoiceView,
    error: Schema.Union([
      PaymentLinkNotFound,
      PaymentLinkExpired,
      OrderAlreadySettled,
      WrongOrderStatus,
      QPayUnavailable,
    ]),
  }),
  Rpc.make("health", {
    error: DatabaseUnavailable,
    success: Schema.Struct({ database: Schema.Literal("ok") }),
  }),
);
