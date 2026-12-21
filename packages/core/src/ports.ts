import type {
  AmazonOrderNumber,
  CustomerId,
  Fulfillment,
  OrderId,
  OrderNumber,
  OrderSource,
  PaymentId,
  PaymentMethod,
  PaymentTerms,
  ProductId,
  QPayInvoiceId,
  SupplierOrderId,
  UserId,
} from "@amerik/contracts";
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import type * as Effect from "effect/Effect";

/** Authenticated caller executing a commerce operation through `@amerik/core`. */
export type Actor = Data.TaggedEnum<{
  readonly Owner: { readonly userId: UserId };
  readonly Packer: { readonly userId: UserId };
  readonly Bot: { readonly channel: "messenger" | "telegram" };
  readonly System: { readonly job: string };
}>;

export const Actor = Data.taggedEnum<Actor>();

/**
 * Operational constants loaded from the single `shop.store_config` row.
 * Never hardcoded in domain code (`amerik/no-hardcoded-store-config`).
 */
export interface StoreConfig {
  readonly deliveryFee: number;
  readonly cutoffHourUb: number;
  readonly cutoffMinuteUb: number;
  readonly khanAccount: string;
  readonly bundle2DiscountPct: number;
  readonly bundle3DiscountPct: number;
  readonly autoCancelPrepayHours: number;
  readonly smsWindowBeforeDays: number;
  readonly smsWindowAfterMinutes: number;
}

/** Carrier/handoff destination for a fulfilled order. */
export type DeliveryProvider = "tu_delivery" | "local_courier" | "pickup" | "in_store";

/** Pure reducer outcome without throwing or allocating Effect fibers. */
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

/** Tagged error base for port failures not already modeled in `@amerik/contracts`. */
export class PortFailure extends Data.TaggedError("PortFailure")<{
  readonly port: string;
  readonly reason: string;
}> {}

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

export interface OrderServicePort {
  readonly place: (input: PlaceOrderInput) => Effect.Effect<OrderSnapshot, PortFailure>;
  readonly cancel: (orderId: OrderId, actor: Actor) => Effect.Effect<OrderSnapshot, PortFailure>;
  readonly markReadyToPack: (
    orderId: OrderId,
    actor: Actor,
  ) => Effect.Effect<OrderSnapshot, PortFailure>;
  readonly markShipped: (
    orderId: OrderId,
    provider: DeliveryProvider,
    actor: Actor,
  ) => Effect.Effect<OrderSnapshot, PortFailure>;
  readonly markDelivered: (
    orderId: OrderId,
    actor: Actor,
  ) => Effect.Effect<OrderSnapshot, PortFailure>;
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

export interface PaymentServicePort {
  readonly confirm: (input: PaymentRecordInput) => Effect.Effect<PaymentSnapshot, PortFailure>;
  readonly refund: (
    orderId: OrderId,
    amount: number,
    actor: Actor,
  ) => Effect.Effect<PaymentSnapshot, PortFailure>;
}

export class PaymentService extends Context.Service<PaymentService, PaymentServicePort>()(
  "amerik/PaymentService",
) {}

export interface StockServicePort {
  readonly move: (
    productId: ProductId,
    delta: number,
    reason: "sale" | "cancel" | "edit" | "receipt" | "count",
    actor: Actor,
    orderId?: OrderId,
    note?: string,
  ) => Effect.Effect<number, PortFailure>;
  readonly getOnHand: (productId: ProductId) => Effect.Effect<number | null, PortFailure>;
}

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

export interface CatalogServicePort {
  readonly getProduct: (
    productId: ProductId,
  ) => Effect.Effect<CatalogProductSummary | null, PortFailure>;
  readonly setPrice: (
    productId: ProductId,
    price: number,
    actor: Actor,
  ) => Effect.Effect<CatalogProductSummary, PortFailure>;
  readonly setActive: (
    productId: ProductId,
    active: boolean,
    actor: Actor,
  ) => Effect.Effect<CatalogProductSummary, PortFailure>;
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

export interface DeliveryServicePort {
  readonly dispatch: (
    request: DispatchRequest,
  ) => Effect.Effect<{ readonly ok: true }, PortFailure>;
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

export interface SupplyServicePort {
  readonly receiveShipment: (
    supplierOrderId: SupplierOrderId,
    amazonOrderNumber: AmazonOrderNumber,
    lines: ReadonlyArray<SupplierReceiptLine>,
    shippingUsdCents: number,
    fxRate: number,
    actor: Actor,
  ) => Effect.Effect<{ readonly receivedCount: number }, PortFailure>;
}

export class SupplyService extends Context.Service<SupplyService, SupplyServicePort>()(
  "amerik/SupplyService",
) {}

export interface QPayInvoiceResult {
  readonly invoiceId: QPayInvoiceId;
  readonly qrText: string;
}

export interface QPayPaymentStatus {
  readonly invoiceId: QPayInvoiceId;
  readonly paidAmount: number;
  readonly providerRef: string;
}

export interface QPayPortApi {
  readonly createInvoice: (
    orderId: OrderId,
    amount: number,
  ) => Effect.Effect<QPayInvoiceResult, PortFailure>;
  readonly verifyInvoice: (
    invoiceId: QPayInvoiceId,
  ) => Effect.Effect<ReadonlyArray<QPayPaymentStatus>, PortFailure>;
}

export class QPayPort extends Context.Service<QPayPort, QPayPortApi>()("amerik/QPayPort") {}

export interface TuDeliveryDispatchInput {
  readonly orderId: OrderId;
  readonly orderNumber: OrderNumber;
  readonly getMoney: 0;
  readonly fingerprint: string;
  readonly address: string;
  readonly phone: string;
}

export interface TuDeliveryPortApi {
  readonly createShipment: (
    input: TuDeliveryDispatchInput,
  ) => Effect.Effect<{ readonly trackingCode: string }, PortFailure>;
}

export class TuDeliveryPort extends Context.Service<TuDeliveryPort, TuDeliveryPortApi>()(
  "amerik/TuDeliveryPort",
) {}

export interface TelegramPortApi {
  readonly sendAdminAlert: (
    kind: string,
    text: string,
    idempotencyKey: string,
  ) => Effect.Effect<void, PortFailure>;
}

export class TelegramPort extends Context.Service<TelegramPort, TelegramPortApi>()(
  "amerik/TelegramPort",
) {}

export interface WeSendPortApi {
  readonly sendSms: (
    phone: string,
    text: string,
    idempotencyKey: string,
  ) => Effect.Effect<void, PortFailure>;
}

export class WeSendPort extends Context.Service<WeSendPort, WeSendPortApi>()("amerik/WeSendPort") {}

export interface MetaCapiPurchaseEvent {
  readonly orderId: OrderId;
  readonly customerId: CustomerId | null;
  readonly valueTugrik: number;
  readonly eventTimeMs: number;
  readonly idempotencyKey: string;
}

export interface MetaCapiPortApi {
  readonly sendPurchase: (event: MetaCapiPurchaseEvent) => Effect.Effect<void, PortFailure>;
}

export class MetaCapiPort extends Context.Service<MetaCapiPort, MetaCapiPortApi>()(
  "amerik/MetaCapiPort",
) {}
