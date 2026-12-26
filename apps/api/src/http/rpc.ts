import {
  ChatService,
  OrderService,
  PaymentService,
  StockService,
  CatalogService,
  SupplyService,
  DeliveryService,
  TuDeliveryPort,
} from "@amerik/core";
import { Database, listCustomersQuery } from "@amerik/db";
import type * as Redacted from "effect/Redacted";
import * as Context from "effect/Context";
import {
  cancelChatOrder,
  changeChatOrderAddress,
  createChatPaymentLink,
  listChatOrders,
  placeChatOrder,
} from "../domain/chat-orders";
import {
  getChat,
  listChatMessages,
  listUnansweredMessages,
  recordChatMessage,
  reserveChatSend,
  saveChatBasket,
  settleChatSend,
  tellMom,
} from "../domain/chats";
import { handoffToCourier, collectCourierCash } from "../domain/courier";
import {
  listPackingQueue,
  markOrderReadyToPack,
  setPackingTick,
  flagPackingShortage,
} from "../domain/packing";
import { dispatchTuBatch, releaseTuDispatch } from "../providers/tu-delivery";
import { listUnmatchedKhanCredits, assignKhanCredit } from "../providers/khan-sms";
import {
  createPaymentLink,
  findOrder,
  resolveOrderTracking,
  resolvePaymentLink,
} from "./payment-links";
import { loadStoreConfig, subscribeRestockWaitlist } from "../domain/store";
import {
  createQPayForLink,
  getStoreProduct,
  listStoreCatalog,
  placeStoreOrder,
  readBasket,
  searchStoreProducts,
} from "../domain/storefront";
import { logStoreSearch } from "../domain/search-log";
import {
  Api,
  CurrentUser,
  type FindOrder,
  HideDefects,
  SHOPPER_IP_HEADER,
  TooManyTries,
} from "@amerik/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Headers from "effect/http/Headers";
import * as HttpServerRequest from "effect/http/HttpServerRequest";

import { findCustomer, getCustomer } from "../domain/customers";
import { listBrands, listCategories, saveBrand, saveCategory } from "../domain/catalog";
import { listRestockWaitlist } from "../domain/waitlist";
import { EdgeCache, type EdgeCacheService, purgeCatalogCache } from "./edge-cache";
import { pingDatabase } from "./health";
import { getOrder, home, listOrders, orderCounts } from "../domain/inbox";
import {
  cancelOrder,
  editOrder,
  markDelivered,
  markShipped,
  placeOrder,
  recordPayment,
} from "../domain/orders";
import { getDraft, startDraft, uploadProductImage } from "../providers/drafts";
import {
  archiveProduct,
  catalogOptions,
  createProduct,
  getProduct,
  listProducts,
  setPrice,
  updateProduct,
} from "../domain/products";
import { browseProducts } from "../domain/product-list";
import { nameProduct } from "../domain/product-names";
import { adjustStock, countStock, receiveStock } from "../domain/stock";
import { closeBatch, getBatch, listBatches, receiveBatch } from "../domain/supply";
import { reopenOrder } from "../domain/unpaid-orders";

class StorefrontSecret extends Context.Service<StorefrontSecret, Redacted.Redacted<string>>()(
  "amerik/StorefrontSecret",
) {}

export class FindOrderLimit extends Context.Service<
  FindOrderLimit,
  {
    readonly allows: (input: FindOrder, caller: Option.Option<string>) => Effect.Effect<boolean>;
  }
>()("amerik/FindOrderLimit") {}

const callerAddress = (rpcHeaders: Headers.Headers) =>
  Effect.map(Effect.serviceOption(HttpServerRequest.HttpServerRequest), (request) =>
    Option.orElse(
      Option.flatMap(request, ({ headers }) => Headers.get(headers, "cf-connecting-ip")),
      () => Headers.get(rpcHeaders, SHOPPER_IP_HEADER),
    ),
  );

export const domainServices = (secret: Redacted.Redacted<string>) =>
  Layer.effectContext(
    Effect.gen(function* services() {
      const database = yield* Database;
      const tu = yield* TuDeliveryPort;

      const run =
        <Input, A, E>(operation: (input: Input, actor: string) => Effect.Effect<A, E, Database>) =>
        (input: Input, actor: string) =>
          operation(input, actor).pipe(Effect.provideService(Database, database));

      return Context.empty().pipe(
        Context.add(StorefrontSecret, secret),
        Context.add(
          OrderService,
          OrderService.of({
            placeOrder: run(placeOrder),
            editOrder: run(editOrder),
            cancelOrder: run((input, actor) => cancelOrder(input.orderId, actor)),
            reopenOrder: run((input, actor) => reopenOrder(input.orderId, actor)),
            markShipped: run((input, actor) => markShipped(input.orderId, actor)),
            markDelivered: run((input, actor) => markDelivered(input.orderId, actor)),
            listPackingQueue: run(listPackingQueue),
            markOrderReadyToPack: run((input, actor) => markOrderReadyToPack(input.orderId, actor)),
            setPackingTick: run(setPackingTick),
            flagPackingShortage: run(flagPackingShortage),
          }),
        ),
        Context.add(
          ChatService,
          ChatService.of({
            recordChatMessage: run(recordChatMessage),
            getChat: run(getChat),
            reserveChatSend: run(reserveChatSend),
            settleChatSend: run(settleChatSend),
            listUnansweredMessages: run(listUnansweredMessages),
            listChatMessages: run(listChatMessages),
            saveChatBasket: run(saveChatBasket),
            placeChatOrder: run(placeChatOrder),
            listChatOrders: run(listChatOrders),
            createChatPaymentLink: run((input) => createChatPaymentLink(input, secret)),
            changeChatOrderAddress: run(changeChatOrderAddress),
            cancelChatOrder: run(cancelChatOrder),
            tellMom: run(tellMom),
          }),
        ),
        Context.add(
          StockService,
          StockService.of({
            countStock: run(countStock),
            adjustStock: run(adjustStock),
            receiveStock: run(receiveStock),
          }),
        ),
        Context.add(
          CatalogService,
          CatalogService.of({
            listProducts: run(listProducts),
            browseProducts: run(browseProducts),
            getProduct: run((input) => getProduct(input.productId)),
            setPrice: run(setPrice),
            createProduct: run(createProduct),
            updateProduct: run(updateProduct),
            archiveProduct: run(archiveProduct),
            nameProduct: run(nameProduct),
            catalogOptions: run(catalogOptions),
          }),
        ),
        Context.add(
          PaymentService,
          PaymentService.of({
            recordPayment: run(recordPayment),
            listUnmatchedKhanCredits: run(listUnmatchedKhanCredits),
            assignKhanCredit: run((input, actor) =>
              assignKhanCredit(input.creditId, input.orderId, actor),
            ),
            createPaymentLink: run((input) => createPaymentLink(input.orderId, secret)),
          }),
        ),
        Context.add(
          DeliveryService,
          DeliveryService.of({
            dispatchTuBatch: run((input, actor) =>
              dispatchTuBatch(input.orderIds, actor).pipe(
                Effect.provideService(TuDeliveryPort, tu),
              ),
            ),
            releaseTuDispatch: run((input) => releaseTuDispatch(input.orderId)),
            handoffToCourier: run((input, actor) => handoffToCourier(input.orderIds, actor)),
            collectCourierCash: run(collectCourierCash),
          }),
        ),
        Context.add(
          SupplyService,
          SupplyService.of({
            listBatches: run(listBatches),
            getBatch: run((input) => getBatch(input.batch)),
            receiveBatch: run(receiveBatch),
            closeBatch: run(closeBatch),
          }),
        ),
      );
    }),
  );

const withActor =
  <Input, A, E, R>(handle: (input: Input, actor: string) => Effect.Effect<A, E, R>) =>
  (input: Input) =>
    Effect.flatMap(CurrentUser, (user) => handle(input, user.email));

const using =
  <Id, Service, Input, A, E>(
    service: Context.Key<Id, Service>,
    pick: (service: Service) => (input: Input, actor: string) => Effect.Effect<A, E>,
  ) =>
  (input: Input, actor: string) =>
    Effect.flatMap(service, (methods) => pick(methods)(input, actor));

export class OutboxDirty extends Context.Service<OutboxDirty, Ref.Ref<boolean>>()(
  "amerik/OutboxDirty",
) {}

const markOutboxDirty = Effect.serviceOption(OutboxDirty).pipe(
  Effect.flatMap(
    Option.match({
      onNone: () => Effect.void,
      onSome: (dirty) => Ref.set(dirty, true),
    }),
  ),
);

const withOutboxDispatch =
  <Input, A, E, R>(handle: (input: Input) => Effect.Effect<A, E, R>) =>
  (input: Input) =>
    handle(input).pipe(Effect.tap(() => markOutboxDirty));

const withCatalogPurge =
  <Input, A, E, R>(handle: (input: Input) => Effect.Effect<A, E, R>) =>
  (input: Input) =>
    handle(input).pipe(Effect.tap(() => purgeCatalogCache()));

const readThrough = <A, E, R>(
  load: () => Effect.Effect<A, E, R>,
  read: (cache: EdgeCacheService) => Effect.Effect<A, E, R>,
) => Effect.flatMap(Effect.serviceOption(EdgeCache), Option.match({ onNone: load, onSome: read }));

const readCachedProduct = (slug: string) =>
  readThrough(
    () => getStoreProduct(slug),
    (cache) => cache.getProduct(slug, () => getStoreProduct(slug)),
  );

const readCachedSearch = (query: string) =>
  readThrough(
    () => searchStoreProducts(query),
    (cache) => cache.searchProducts(query, () => searchStoreProducts(query)),
  );

export const ApiHandlers = Api.toLayer({
  health: () => Effect.as(pingDatabase, { database: "ok" } satisfies { database: "ok" }),
  me: withActor(() => CurrentUser.useSync(({ email, role }) => ({ email, role }))),
  listOrders: withActor((input) => listOrders(input)),
  getOrder: withActor(({ orderId }) => getOrder(orderId)),
  findCustomer: withActor(({ phone }) => findCustomer(phone)),
  home: withActor(() => home()),
  orderCounts: withActor(() => orderCounts()),
  placeOrder: withOutboxDispatch(
    withCatalogPurge(withActor(using(OrderService, (orders) => orders.placeOrder))),
  ),
  editOrder: withOutboxDispatch(
    withCatalogPurge(withActor(using(OrderService, (orders) => orders.editOrder))),
  ),
  cancelOrder: withOutboxDispatch(
    withCatalogPurge(withActor(using(OrderService, (orders) => orders.cancelOrder))),
  ),
  reopenOrder: withOutboxDispatch(
    withCatalogPurge(withActor(using(OrderService, (orders) => orders.reopenOrder))),
  ),
  markShipped: withOutboxDispatch(
    withCatalogPurge(withActor(using(OrderService, (orders) => orders.markShipped))),
  ),
  markDelivered: withActor(using(OrderService, (orders) => orders.markDelivered)),
  listPackingQueue: withActor(using(OrderService, (orders) => orders.listPackingQueue)),
  markOrderReadyToPack: withOutboxDispatch(
    withCatalogPurge(withActor(using(OrderService, (orders) => orders.markOrderReadyToPack))),
  ),
  setPackingTick: withActor(using(OrderService, (orders) => orders.setPackingTick)),
  flagPackingShortage: withOutboxDispatch(
    withActor(using(OrderService, (orders) => orders.flagPackingShortage)),
  ),
  countStock: withOutboxDispatch(
    withCatalogPurge(withActor(using(StockService, (stock) => stock.countStock))),
  ),
  adjustStock: withOutboxDispatch(
    withCatalogPurge(withActor(using(StockService, (stock) => stock.adjustStock))),
  ),
  receiveStock: withOutboxDispatch(
    withCatalogPurge(withActor(using(StockService, (stock) => stock.receiveStock))),
  ),
  listProducts: withActor(using(CatalogService, (catalog) => catalog.listProducts)),
  browseProducts: withActor(using(CatalogService, (catalog) => catalog.browseProducts)),
  getProduct: withActor(using(CatalogService, (catalog) => catalog.getProduct)),
  setPrice: withCatalogPurge(withActor(using(CatalogService, (catalog) => catalog.setPrice))),
  createProduct: withOutboxDispatch(
    withCatalogPurge(withActor(using(CatalogService, (catalog) => catalog.createProduct))),
  ),
  updateProduct: withCatalogPurge(
    withActor(using(CatalogService, (catalog) => catalog.updateProduct)),
  ),
  uploadProductImage: withActor(({ data }) => uploadProductImage(data)),
  listCustomers: withActor((input) => listCustomersQuery(input)),
  getCustomer: withActor(({ customerId }) => getCustomer(customerId)),
  listBrands: withActor(() => listBrands()),
  saveBrand: withCatalogPurge(withActor((input) => saveBrand(input))),
  listCategories: withActor(() => listCategories()),
  saveCategory: withCatalogPurge(withActor((input) => saveCategory(input))),
  listRestockWaitlist: withActor((input) => listRestockWaitlist(input)),
  archiveProduct: withCatalogPurge(
    withActor(using(CatalogService, (catalog) => catalog.archiveProduct)),
  ),
  nameProduct: withCatalogPurge(withActor(using(CatalogService, (catalog) => catalog.nameProduct))),
  catalogOptions: withActor(using(CatalogService, (catalog) => catalog.catalogOptions)),
  recordPayment: withOutboxDispatch(
    withCatalogPurge(withActor(using(PaymentService, (payments) => payments.recordPayment))),
  ),
  listUnmatchedKhanCredits: withActor(
    using(PaymentService, (payments) => payments.listUnmatchedKhanCredits),
  ),
  assignKhanCredit: withOutboxDispatch(
    withCatalogPurge(withActor(using(PaymentService, (payments) => payments.assignKhanCredit))),
  ),
  createPaymentLink: withActor(using(PaymentService, (payments) => payments.createPaymentLink)),
  dispatchTuBatch: withOutboxDispatch(
    withCatalogPurge(withActor(using(DeliveryService, (delivery) => delivery.dispatchTuBatch))),
  ),
  releaseTuDispatch: withActor(using(DeliveryService, (delivery) => delivery.releaseTuDispatch)),
  handoffToCourier: withOutboxDispatch(
    withCatalogPurge(withActor(using(DeliveryService, (delivery) => delivery.handoffToCourier))),
  ),
  collectCourierCash: withOutboxDispatch(
    withActor(using(DeliveryService, (delivery) => delivery.collectCourierCash)),
  ),
  listBatches: withActor(using(SupplyService, (supply) => supply.listBatches)),
  getBatch: withActor(using(SupplyService, (supply) => supply.getBatch)),
  receiveBatch: withOutboxDispatch(
    withCatalogPurge(withActor(using(SupplyService, (supply) => supply.receiveBatch))),
  ),
  closeBatch: withActor(using(SupplyService, (supply) => supply.closeBatch)),
  startDraft: withActor(({ source }) => startDraft(source)),
  getDraft: withActor(({ draftId }) => getDraft(draftId)),
  recordChatMessage: withActor(using(ChatService, (chats) => chats.recordChatMessage)),
  getChat: withActor(using(ChatService, (chats) => chats.getChat)),
  reserveChatSend: withActor(using(ChatService, (chats) => chats.reserveChatSend)),
  settleChatSend: withActor(using(ChatService, (chats) => chats.settleChatSend)),
  listUnansweredMessages: withActor(using(ChatService, (chats) => chats.listUnansweredMessages)),
  listChatMessages: withActor(using(ChatService, (chats) => chats.listChatMessages)),
  saveChatBasket: withActor(using(ChatService, (chats) => chats.saveChatBasket)),
  placeChatOrder: withOutboxDispatch(
    withCatalogPurge(withActor(using(ChatService, (chats) => chats.placeChatOrder))),
  ),
  listChatOrders: withActor(using(ChatService, (chats) => chats.listChatOrders)),
  createChatPaymentLink: withActor(using(ChatService, (chats) => chats.createChatPaymentLink)),
  changeChatOrderAddress: withActor(using(ChatService, (chats) => chats.changeChatOrderAddress)),
  cancelChatOrder: withOutboxDispatch(
    withCatalogPurge(withActor(using(ChatService, (chats) => chats.cancelChatOrder))),
  ),
  tellMom: withOutboxDispatch(withActor(using(ChatService, (chats) => chats.tellMom))),
  storeConfig: () => loadStoreConfig(),
  subscribeRestockWaitlist: (input) => subscribeRestockWaitlist(input),
  listStoreCatalog: () =>
    readThrough(listStoreCatalog, (cache) => cache.getCatalog(listStoreCatalog)),
  getStoreProduct: ({ slug }) => readCachedProduct(slug),
  searchStoreProducts: ({ query }) => readCachedSearch(query),
  logStoreSearch: (input) => logStoreSearch(input),
  readBasket: ({ productIds }) => readBasket(productIds),
  placeStoreOrder: withCatalogPurge((input) =>
    StorefrontSecret.use((secret) => placeStoreOrder(input, secret)),
  ),
  resolvePaymentLink: ({ code }) =>
    StorefrontSecret.use((secret) => resolvePaymentLink(code, secret)),
  resolveOrderTracking: ({ token }) =>
    StorefrontSecret.use((secret) => resolveOrderTracking(token, secret)),
  findOrder: (input, { headers }) =>
    callerAddress(headers).pipe(
      Effect.flatMap((caller) => FindOrderLimit.use((limit) => limit.allows(input, caller))),
      Effect.filterOrFail(Boolean, () => new TooManyTries()),
      Effect.andThen(StorefrontSecret.use((secret) => findOrder(input, secret))),
    ),
  createQPayForLink: ({ code }) =>
    StorefrontSecret.use((secret) => createQPayForLink(code, secret)),
});

export const HideDefectsLive = Layer.succeed(
  HideDefects,
  HideDefects.of((effect) =>
    Effect.catchDefect(effect, (defect) =>
      Effect.logError("rpc defect", defect).pipe(Effect.andThen(Effect.die("internal error"))),
    ),
  ),
);
