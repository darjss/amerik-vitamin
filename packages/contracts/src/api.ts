import {
  KhanCreditSummary,
  PaymentLinkView,
  KhanCreditUnavailable,
  OrderAlreadySettled,
  PaymentLinkExpired,
  PaymentLinkNotFound,
  QPayUnavailable,
  TrackingNotFound,
} from "./payment.ts";
import {
  StoreConfigView,
  PackingQueueResponse,
  ReadyToPack,
  SetPackingTick,
  FlagPackingShortage,
  PackingTick,
  IncompletePackingLines,
  InvalidPackingQuantity,
  WaitlistSubscribeInput,
} from "./packing.ts";
import {
  InvalidCourierCashAmount,
  CollectCourierCash,
  CourierCashResult,
  CourierHandoff,
  TuDispatchResult,
  TuDeliveryUnavailable,
  TuZoneNotConfigured,
  OrderUnpaidForTu,
} from "./delivery.ts";
import * as Schema from "effect/Schema";
import * as Rpc from "effect/rpc/Rpc";
import * as RpcGroup from "effect/rpc/RpcGroup";
import * as RpcMiddleware from "effect/rpc/RpcMiddleware";

import {
  BrandRow,
  CategoryRow,
  CustomerDetail,
  CustomerIdNotFound,
  CustomerListInput,
  CustomerSummary,
  InvalidSlug,
  ListRestockWaitlist,
  RestockWaitlistRow,
  SaveBrand,
  SaveCategory,
} from "./admin.ts";
import { Authenticated, SessionUser } from "./auth.ts";
import {
  ChangeChatOrderAddress,
  ChatAction,
  ChatBasketIncomplete,
  ChatMessage,
  ChatNotFound,
  ChatOrder,
  ChatOrderAction,
  ChatOrderChanged,
  ChatSendNotFound,
  ChatSendTaken,
  ChatView,
  ListChatMessages,
  ListUnansweredMessages,
  MomHasChat,
  MomNotInChat,
  PlaceChatOrder,
  RecordChatMessage,
  RecordedChatMessage,
  ReserveChatSend,
  SaveChatBasket,
  SettleChatSend,
  UnansweredMessage,
} from "./chat.ts";
import { Home } from "./home.ts";
import {
  BrandId,
  CategoryId,
  ChatMessageId,
  CustomerId,
  KhanBankCreditId,
  OrderId,
  OrderNumber,
  PaymentId,
  ProductId,
} from "./ids.ts";
import {
  Customer,
  CustomerNotFound,
  EditOrder,
  InvalidOrder,
  ListOrders,
  ManualPayment,
  OrderAction,
  OrderCounts,
  OrderDetail,
  OrderNotFound,
  OrderStatus,
  OrderSummary,
  PaymentConflict,
  Phone,
  PlaceOrder,
  RefundExceedsPaid,
  WrongOrderStatus,
} from "./order.ts";
import {
  ArchiveProduct,
  CatalogOptions,
  BrowseProducts,
  CountStock,
  DraftId,
  DraftNotFound,
  DraftSource,
  DraftState,
  DuplicateProduct,
  InvalidImage,
  NewProduct,
  ProductDetail,
  ProductList,
  ProductRow,
  ProductUnavailable,
  ReceiveStock,
  SetPrice,
  UpdateProduct,
  UploadProductImage,
} from "./product.ts";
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
  StoreProductCard,
  StoreProductLookup,
  StoreProductNotFound,
} from "./storefront.ts";
import {
  Batch,
  BatchDetail,
  BatchNotFound,
  CloseBatch,
  Day,
  NothingOpen,
  ReceiveBatch,
} from "./supply.ts";

export class DatabaseUnavailable extends Schema.TaggedError<
  DatabaseUnavailable,
  { readonly brand: unique symbol }
>()("DatabaseUnavailable", {}) {}

export class HideDefects extends RpcMiddleware.Service<HideDefects>()("amerik/HideDefects") {}

const OrderWrite = Schema.Union([OrderNotFound, WrongOrderStatus]);

const BatchOrders = { orderIds: Schema.NonEmptyArray(OrderId) };

const PackingError = Schema.Union([InvalidPackingQuantity, OrderNotFound]);

const Dashboard = RpcGroup.make(
  Rpc.make("me", { success: SessionUser }),
  Rpc.make("listPackingQueue", { success: PackingQueueResponse }),
  Rpc.make("markOrderReadyToPack", {
    payload: OrderAction,
    success: ReadyToPack,
    error: Schema.Union([OrderWrite, IncompletePackingLines]),
  }),
  Rpc.make("setPackingTick", {
    payload: SetPackingTick,
    success: PackingTick,
    error: PackingError,
  }),
  Rpc.make("flagPackingShortage", {
    payload: FlagPackingShortage,
    success: PackingTick,
    error: PackingError,
  }),
  Rpc.make("dispatchTuBatch", {
    payload: BatchOrders,
    success: Schema.Array(TuDispatchResult),
    error: Schema.Union([
      OrderWrite,
      TuDeliveryUnavailable,
      TuZoneNotConfigured,
      OrderUnpaidForTu,
      IncompletePackingLines,
    ]),
  }),
  Rpc.make("releaseTuDispatch", { payload: OrderAction, error: OrderWrite }),
  Rpc.make("handoffToCourier", {
    payload: BatchOrders,
    success: Schema.Array(CourierHandoff),
    error: Schema.Union([OrderWrite, IncompletePackingLines]),
  }),
  Rpc.make("collectCourierCash", {
    payload: CollectCourierCash,
    success: CourierCashResult,
    error: Schema.Union([OrderWrite, InvalidCourierCashAmount, PaymentConflict, RefundExceedsPaid]),
  }),
  Rpc.make("listUnmatchedKhanCredits", { success: Schema.Array(KhanCreditSummary) }),
  Rpc.make("assignKhanCredit", {
    payload: { creditId: KhanBankCreditId, orderId: OrderId },
    success: Schema.Struct({ paymentId: PaymentId, attachedToManual: Schema.Boolean }),
    error: Schema.Union([KhanCreditUnavailable, OrderNotFound, PaymentConflict, RefundExceedsPaid]),
  }),
  Rpc.make("createPaymentLink", {
    payload: OrderAction,
    success: PaymentLinkView,
    error: OrderNotFound,
  }),
  Rpc.make("listOrders", { payload: ListOrders, success: Schema.Array(OrderSummary) }),
  Rpc.make("getOrder", { payload: OrderAction, success: OrderDetail, error: OrderNotFound }),
  Rpc.make("findCustomer", {
    payload: { phone: Phone },
    success: Customer,
    error: CustomerNotFound,
  }),
  Rpc.make("home", { success: Home }),
  Rpc.make("orderCounts", { success: OrderCounts }),
  Rpc.make("listProducts", { success: Schema.Array(ProductRow) }),
  Rpc.make("browseProducts", { payload: BrowseProducts, success: ProductList }),
  Rpc.make("placeOrder", {
    payload: PlaceOrder,
    success: Schema.Struct({ orderId: OrderId, number: OrderNumber, total: Schema.Int }),
    error: Schema.Union([InvalidOrder, ProductUnavailable]),
  }),
  Rpc.make("editOrder", {
    payload: EditOrder,
    success: Schema.Struct({ total: Schema.Int, status: OrderStatus }),
    error: Schema.Union([OrderNotFound, WrongOrderStatus, InvalidOrder, ProductUnavailable]),
  }),
  Rpc.make("recordPayment", {
    payload: ManualPayment,
    success: Schema.Struct({ paymentId: PaymentId, status: OrderStatus }),

    error: Schema.Union([OrderNotFound, RefundExceedsPaid, PaymentConflict]),
  }),
  Rpc.make("markShipped", {
    payload: OrderAction,
    error: Schema.Union([OrderWrite, IncompletePackingLines]),
  }),
  Rpc.make("markDelivered", { payload: OrderAction, error: OrderWrite }),
  Rpc.make("cancelOrder", { payload: OrderAction, error: OrderWrite }),
  Rpc.make("countStock", {
    payload: CountStock,
    success: Schema.Struct({ stock: Schema.Int, change: Schema.Int }),
    error: ProductUnavailable,
  }),
  Rpc.make("getProduct", {
    payload: { productId: ProductId },
    success: ProductDetail,
    error: ProductUnavailable,
  }),
  Rpc.make("receiveStock", {
    payload: ReceiveStock,
    success: Schema.Struct({ stock: Schema.Int }),
    error: ProductUnavailable,
  }),
  Rpc.make("setPrice", { payload: SetPrice, error: ProductUnavailable }),
  Rpc.make("catalogOptions", { success: CatalogOptions }),
  Rpc.make("startDraft", { payload: { source: DraftSource }, success: DraftId }),
  Rpc.make("getDraft", {
    payload: { draftId: DraftId },
    success: DraftState,
    error: DraftNotFound,
  }),
  Rpc.make("createProduct", {
    payload: NewProduct,
    success: ProductId,
    error: DuplicateProduct,
  }),
  Rpc.make("archiveProduct", { payload: ArchiveProduct, error: ProductUnavailable }),
  Rpc.make("listBatches", { success: Schema.Array(Batch) }),
  Rpc.make("getBatch", { payload: { batch: Day }, success: BatchDetail, error: BatchNotFound }),
  Rpc.make("receiveBatch", {
    payload: ReceiveBatch,
    success: Schema.Struct({ received: Schema.Int, stock: Schema.Int }),
    error: Schema.Union([BatchNotFound, NothingOpen]),
  }),
  Rpc.make("closeBatch", {
    payload: CloseBatch,
    error: Schema.Union([BatchNotFound, NothingOpen]),
  }),
  Rpc.make("updateProduct", {
    payload: UpdateProduct,
    error: ProductUnavailable,
  }),
  Rpc.make("uploadProductImage", {
    payload: UploadProductImage,
    success: Schema.Struct({ url: Schema.String }),
    error: InvalidImage,
  }),
  Rpc.make("listCustomers", {
    payload: CustomerListInput,
    success: Schema.Array(CustomerSummary),
  }),
  Rpc.make("getCustomer", {
    payload: { customerId: CustomerId },
    success: CustomerDetail,
    error: CustomerIdNotFound,
  }),
  Rpc.make("listBrands", { success: Schema.Array(BrandRow) }),
  Rpc.make("saveBrand", { payload: SaveBrand, success: BrandId, error: InvalidSlug }),
  Rpc.make("listCategories", { success: Schema.Array(CategoryRow) }),
  Rpc.make("saveCategory", { payload: SaveCategory, success: CategoryId, error: InvalidSlug }),
  Rpc.make("listRestockWaitlist", {
    payload: ListRestockWaitlist,
    success: Schema.Array(RestockWaitlistRow),
  }),
).middleware(Authenticated);

export type DashboardError = Rpc.Error<RpcGroup.Rpcs<typeof Dashboard>>;

const Chats = RpcGroup.make(
  Rpc.make("recordChatMessage", { payload: RecordChatMessage, success: RecordedChatMessage }),
  Rpc.make("getChat", { payload: ChatAction, success: ChatView, error: ChatNotFound }),
  Rpc.make("reserveChatSend", {
    payload: ReserveChatSend,
    success: Schema.Struct({ messageId: ChatMessageId }),
    error: Schema.Union([ChatNotFound, ChatSendTaken, MomHasChat]),
  }),
  Rpc.make("settleChatSend", {
    payload: SettleChatSend,
    error: Schema.Union([ChatNotFound, ChatSendNotFound]),
  }),
  Rpc.make("listUnansweredMessages", {
    payload: ListUnansweredMessages,
    success: Schema.Array(UnansweredMessage),
  }),
  Rpc.make("listChatMessages", { payload: ListChatMessages, success: Schema.Array(ChatMessage) }),
  Rpc.make("saveChatBasket", { payload: SaveChatBasket, error: ChatNotFound }),
  Rpc.make("placeChatOrder", {
    payload: PlaceChatOrder,
    success: Schema.Struct({ orderId: OrderId, number: OrderNumber, total: Schema.Int }),
    error: Schema.Union([
      ChatNotFound,
      ChatBasketIncomplete,
      ChatOrderChanged,
      InvalidOrder,
      MomNotInChat,
    ]),
  }),
  Rpc.make("listChatOrders", { payload: ChatAction, success: Schema.Array(ChatOrder) }),
  Rpc.make("createChatPaymentLink", {
    payload: ChatOrderAction,
    success: PaymentLinkView,
    error: OrderNotFound,
  }),
  Rpc.make("changeChatOrderAddress", {
    payload: ChangeChatOrderAddress,
    error: Schema.Union([OrderNotFound, WrongOrderStatus, InvalidOrder]),
  }),
  Rpc.make("cancelChatOrder", { payload: ChatOrderAction, error: OrderWrite }),
).middleware(Authenticated);

export class Api extends RpcGroup.make(
  Rpc.make("storeConfig", { success: StoreConfigView }),
  Rpc.make("subscribeRestockWaitlist", {
    payload: WaitlistSubscribeInput,
    error: ProductUnavailable,
  }),
  Rpc.make("listStoreCatalog", { success: StoreCatalog }),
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
)
  .merge(Dashboard)
  .merge(Chats)
  .middleware(HideDefects) {}
