import type * as Rpc from "effect/rpc/Rpc";
import type * as RpcGroup from "effect/rpc/RpcGroup";
import type {
  Api,
  DeliveryZone,
  StoreConfigView,
  TelegramUnavailable,
  WeSendUnavailable,
  MetaCapiUnavailable,
  OutboxId,
  QPayInvoiceResult,
  QPayPaymentStatus,
  QPayUnavailable,
  TuDeliveryUnavailable,
  TuZoneNotConfigured,
  TuExternalId,
  TuDispatchRequest,
  Fulfillment,
  OrderId,
  OrderNumber,
  OrderSource,
  PaymentId,
  PaymentMethod,
  PaymentTerms,
  ProductId,
  QPayInvoiceId,
  UserId,
} from "@amerik/contracts";
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import type * as Effect from "effect/Effect";

export type Actor = Data.TaggedEnum<{
  readonly Owner: { readonly userId: UserId };
  readonly Packer: { readonly userId: UserId };
  readonly Bot: { readonly channel: "messenger" | "telegram" };
  readonly System: { readonly job: string };
}>;

export const Actor = Data.taggedEnum<Actor>();

export type StoreConfig = Omit<StoreConfigView, "khanAccountFull" | "khanAccountName">;

export type DeliveryProvider = "tu_delivery" | "local_courier" | "pickup" | "in_store";

export interface ReducerOk<S, E> {
  readonly ok: true;
  readonly state: S;
  readonly events: ReadonlyArray<E>;
}

export interface ReducerErr<Err> {
  readonly ok: false;
  readonly error: Err;
}

export type ReducerResult<S, E, Err> = ReducerOk<S, E> | ReducerErr<Err>;

export const reducerOk = <S, E>(state: S, events: ReadonlyArray<E> = []): ReducerOk<S, E> => ({
  ok: true,
  state,
  events,
});

export const reducerErr = <Err>(error: Err): ReducerErr<Err> => ({
  ok: false,
  error,
});

export interface OrderDraftLine {
  readonly productId: ProductId;
  readonly quantity: number;
  readonly unitPrice?: number;
}

export interface PlaceOrderInput {
  readonly actor: Actor;
  readonly source: OrderSource;
  readonly terms: PaymentTerms;
  readonly fulfillment: Fulfillment;
  readonly lines: ReadonlyArray<OrderDraftLine>;
  readonly phone?: string;
  readonly address?: string;
  readonly notes?: string;
}

export interface OrderSnapshot {
  readonly id: OrderId;
  readonly number: OrderNumber;
  readonly status: "new" | "paid" | "ready_to_pack" | "shipped" | "delivered" | "cancelled";
  readonly terms: PaymentTerms;
  readonly source: OrderSource;
  readonly fulfillment: Fulfillment;
  readonly total: number;
  readonly paid: number;
  readonly balance: number;
}

export class OrderService extends Context.Service<OrderService, OrderServicePort>()(
  "amerik/OrderService",
) {}

export interface PaymentRecordInput {
  readonly orderId: OrderId;
  readonly amount: number;
  readonly method: PaymentMethod;
  readonly providerRef?: string;
  readonly actor: Actor;
}

export interface PaymentSnapshot {
  readonly id: PaymentId;
  readonly orderId: OrderId;
  readonly amount: number;
  readonly method: PaymentMethod;
  readonly balance: number;
}

export class PaymentService extends Context.Service<PaymentService, PaymentServicePort>()(
  "amerik/PaymentService",
) {}

export class StockService extends Context.Service<StockService, StockServicePort>()(
  "amerik/StockService",
) {}

export interface CatalogProductSummary {
  readonly id: ProductId;
  readonly name: string;
  readonly price: number;
  readonly stock: number | null;
  readonly weightGrams: number | null;
  readonly active: boolean;
}

export class CatalogService extends Context.Service<CatalogService, CatalogServicePort>()(
  "amerik/CatalogService",
) {}

export interface DispatchRequest {
  readonly orderId: OrderId;
  readonly provider: DeliveryProvider;
  readonly getMoney: number;
  readonly fingerprint: string;
  readonly actor: Actor;
}

export class DeliveryService extends Context.Service<DeliveryService, DeliveryServicePort>()(
  "amerik/DeliveryService",
) {}

export interface SupplierReceiptLine {
  readonly productId: ProductId;
  readonly quantity: number;
  readonly unitCostCents: number;
  readonly weightGrams: number | null;
}

export class SupplyService extends Context.Service<SupplyService, SupplyServicePort>()(
  "amerik/SupplyService",
) {}

type Operations = RpcGroup.Rpcs<typeof Api>;

type DomainMethods<Names extends Operations["_tag"]> = {
  readonly [Name in Names]: (
    input: Rpc.Payload<Rpc.ExtractTag<Operations, Name>>,
    actor: string,
  ) => Effect.Effect<
    Rpc.Success<Rpc.ExtractTag<Operations, Name>>,
    Rpc.ExtractTag<Operations, Name>["errorSchema"]["Type"]
  >;
};

export type OrderServicePort = DomainMethods<
  | "placeOrder"
  | "editOrder"
  | "cancelOrder"
  | "markShipped"
  | "markDelivered"
  | "listPackingQueue"
  | "markOrderReadyToPack"
  | "setPackingTick"
  | "flagPackingShortage"
>;

export type PaymentServicePort = DomainMethods<
  "recordPayment" | "listUnmatchedKhanCredits" | "assignKhanCredit" | "createPaymentLink"
>;

export type StockServicePort = DomainMethods<"countStock" | "receiveStock">;

export type CatalogServicePort = DomainMethods<
  | "listProducts"
  | "browseProducts"
  | "getProduct"
  | "setPrice"
  | "createProduct"
  | "updateProduct"
  | "archiveProduct"
  | "catalogOptions"
>;

export type SupplyServicePort = DomainMethods<
  "listBatches" | "getBatch" | "receiveBatch" | "closeBatch"
>;

export type DeliveryServicePort = DomainMethods<
  "dispatchTuBatch" | "releaseTuDispatch" | "handoffToCourier" | "collectCourierCash"
>;

export interface QPayPortApi {
  readonly createInvoice: (input: {
    readonly orderId: OrderId;
    readonly senderInvoiceNo: string;
    readonly amount: number;
    readonly description: string;
  }) => Effect.Effect<typeof QPayInvoiceResult.Type, QPayUnavailable>;
  readonly checkInvoice: (
    invoiceId: QPayInvoiceId,
  ) => Effect.Effect<typeof QPayPaymentStatus.Type, QPayUnavailable>;
}

export class QPayPort extends Context.Service<QPayPort, QPayPortApi>()("amerik/QPayPort") {}

export type TuDeliveryDispatchInput = TuDispatchRequest;

export interface TuDeliveryPortApi {
  readonly validateZone: (zone: DeliveryZone) => Effect.Effect<void, TuZoneNotConfigured>;
  readonly dispatchOrder: (
    input: TuDeliveryDispatchInput,
  ) => Effect.Effect<
    { readonly externalId: TuExternalId },
    TuDeliveryUnavailable | TuZoneNotConfigured
  >;
}

export class TuDeliveryPort extends Context.Service<TuDeliveryPort, TuDeliveryPortApi>()(
  "amerik/TuDeliveryPort",
) {}

export interface TelegramPortApi {
  readonly send: (text: string) => Effect.Effect<void, TelegramUnavailable>;
}

export class TelegramPort extends Context.Service<TelegramPort, TelegramPortApi>()(
  "amerik/TelegramPort",
) {}

interface OutboxMessage {
  readonly id: OutboxId;
  readonly text: string;
  readonly idempotencyKey: string | null;
  readonly payload: unknown;
  readonly createdAt: Date;
}

export interface WeSendPortApi {
  readonly sendSms: (
    message: OutboxMessage & {
      readonly kind:
        | "wesend_sms"
        | "restock_waitlist"
        | "order_dispatched"
        | "abandoned_pay_reminder";
    },
  ) => Effect.Effect<void, WeSendUnavailable>;
}

export class WeSendPort extends Context.Service<WeSendPort, WeSendPortApi>()("amerik/WeSendPort") {}

export interface MetaCapiPortApi {
  readonly sendPurchase: (message: OutboxMessage) => Effect.Effect<void, MetaCapiUnavailable>;
}

export class MetaCapiPort extends Context.Service<MetaCapiPort, MetaCapiPortApi>()(
  "amerik/MetaCapiPort",
) {}
