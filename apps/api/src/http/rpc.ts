import {
  OrderService,
  PaymentService,
  StockService,
  CatalogService,
  SupplyService,
  DeliveryService,
  TuDeliveryPort,
} from "@amerik/core";
import { Database } from "@amerik/db";
import type * as Redacted from "effect/Redacted";
import * as Context from "effect/Context";
import { handoffToCourier, collectCourierCash } from "../domain/courier";
import {
  listPackingQueue,
  markOrderReadyToPack,
  setPackingTick,
  flagPackingShortage,
} from "../domain/packing";
import { dispatchTuBatch, releaseTuDispatch } from "../providers/tu-delivery";
import { listUnmatchedKhanCredits, assignKhanCredit } from "../providers/khan-sms";
import { createPaymentLink, resolveOrderTracking, resolvePaymentLink } from "./payment-links";
import { loadStoreConfig, subscribeRestockWaitlist } from "../domain/store";
import {
  createQPayForLink,
  getStoreProduct,
  listStoreCatalog,
  placeStoreOrder,
  searchStoreProducts,
} from "../domain/storefront";
import { logStoreSearch } from "../domain/search-log";
import { Api, CurrentUser, HideDefects } from "@amerik/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import { findCustomer, getCustomer, listCustomers } from "../domain/customers";
import { listBrands, listCategories, saveBrand, saveCategory } from "../domain/catalog";
import { listRestockWaitlist } from "../domain/waitlist";
import { EdgeCache, purgeCatalogCache } from "./edge-cache";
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
import { countStock, receiveStock } from "../domain/stock";
import { closeBatch, getBatch, listBatches, receiveBatch } from "../domain/supply";

class StorefrontSecret extends Context.Service<StorefrontSecret, Redacted.Redacted<string>>()(
  "amerik/StorefrontSecret",
) {}

export const domainServices = (secret: Redacted.Redacted<string>) =>
  Layer.effectContext(
    Effect.gen(function* services() {
      const database = yield* Database;
      const tu = yield* TuDeliveryPort;
      const provide = Effect.provideService(Database, database);

      return Context.empty().pipe(
        Context.add(StorefrontSecret, secret),
        Context.add(
          OrderService,
          OrderService.of({
            placeOrder: (input, actor) => placeOrder(input, actor).pipe(provide),
            editOrder: (input, actor) => editOrder(input, actor).pipe(provide),
            cancelOrder: (input, actor) => cancelOrder(input.orderId, actor).pipe(provide),
            markShipped: (input, actor) => markShipped(input.orderId, actor).pipe(provide),
            markDelivered: (input, actor) => markDelivered(input.orderId, actor).pipe(provide),
            listPackingQueue: () => listPackingQueue().pipe(provide),
            markOrderReadyToPack: (input, actor) =>
              markOrderReadyToPack(input.orderId, actor).pipe(provide),
            setPackingTick: (input, actor) => setPackingTick(input, actor).pipe(provide),
            flagPackingShortage: (input, actor) => flagPackingShortage(input, actor).pipe(provide),
          }),
        ),
        Context.add(
          StockService,
          StockService.of({
            countStock: (input, actor) => countStock(input, actor).pipe(provide),
            receiveStock: (input, actor) => receiveStock(input, actor).pipe(provide),
          }),
        ),
        Context.add(
          CatalogService,
          CatalogService.of({
            listProducts: () => listProducts().pipe(provide),
            browseProducts: (input) => browseProducts(input).pipe(provide),
            getProduct: (input) => getProduct(input.productId).pipe(provide),
            setPrice: (input) => setPrice(input).pipe(provide),
            createProduct: (input, actor) => createProduct(input, actor).pipe(provide),
            updateProduct: (input) => updateProduct(input).pipe(provide),
            archiveProduct: (input) => archiveProduct(input).pipe(provide),
            catalogOptions: () => catalogOptions().pipe(provide),
          }),
        ),
        Context.add(
          PaymentService,
          PaymentService.of({
            recordPayment: (input, actor) => recordPayment(input, actor).pipe(provide),
            listUnmatchedKhanCredits: () => listUnmatchedKhanCredits().pipe(provide),
            assignKhanCredit: (input, actor) =>
              assignKhanCredit(input.creditId, input.orderId, actor).pipe(provide),
            createPaymentLink: (input) => createPaymentLink(input.orderId, secret).pipe(provide),
          }),
        ),
        Context.add(
          DeliveryService,
          DeliveryService.of({
            dispatchTuBatch: (input, actor) =>
              dispatchTuBatch(input.orderIds, actor).pipe(
                provide,
                Effect.provideService(TuDeliveryPort, tu),
              ),
            releaseTuDispatch: (input) => releaseTuDispatch(input.orderId).pipe(provide),
            handoffToCourier: (input, actor) =>
              handoffToCourier(input.orderIds, actor).pipe(provide),
            collectCourierCash: (input, actor) => collectCourierCash(input, actor).pipe(provide),
          }),
        ),
        Context.add(
          SupplyService,
          SupplyService.of({
            listBatches: () => listBatches().pipe(provide),
            getBatch: (input) => getBatch(input.batch).pipe(provide),
            receiveBatch: (input, actor) => receiveBatch(input, actor).pipe(provide),
            closeBatch: (input) => closeBatch(input).pipe(provide),
          }),
        ),
      );
    }),
  );

const withActor = <A, E, R>(write: (actor: string) => Effect.Effect<A, E, R>) =>
  Effect.flatMap(
    CurrentUser.useSync((user) => user.email),
    write,
  );

const withCatalogPurge = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(Effect.tap(() => purgeCatalogCache()));

const readCachedCatalog = () =>
  Effect.serviceOption(EdgeCache).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => listStoreCatalog(),
        onSome: (cache) => cache.getCatalog(() => listStoreCatalog()),
      }),
    ),
  );

const readCachedProduct = (slug: string) =>
  Effect.serviceOption(EdgeCache).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => getStoreProduct(slug),
        onSome: (cache) => cache.getProduct(slug, () => getStoreProduct(slug)),
      }),
    ),
  );

const readCachedSearch = (query: string) =>
  Effect.serviceOption(EdgeCache).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => searchStoreProducts(query),
        onSome: (cache) => cache.searchProducts(query, () => searchStoreProducts(query)),
      }),
    ),
  );

export const ApiHandlers = Api.toLayer({
  health: () => Effect.as(pingDatabase, { database: "ok" } satisfies { database: "ok" }),
  me: () => withActor(() => CurrentUser.useSync(({ email, role }) => ({ email, role }))),
  listOrders: (input) => withActor(() => listOrders(input)),
  getOrder: ({ orderId }) => withActor(() => getOrder(orderId)),
  findCustomer: ({ phone }) => withActor(() => findCustomer(phone)),
  home: () => withActor(() => home()),
  orderCounts: () => withActor(() => orderCounts()),
  placeOrder: (input) =>
    withCatalogPurge(
      withActor((actor) => OrderService.use((service) => service.placeOrder(input, actor))),
    ),
  editOrder: (input) =>
    withCatalogPurge(
      withActor((actor) => OrderService.use((service) => service.editOrder(input, actor))),
    ),
  cancelOrder: (input) =>
    withCatalogPurge(
      withActor((actor) => OrderService.use((service) => service.cancelOrder(input, actor))),
    ),
  markShipped: (input) =>
    withActor((actor) => OrderService.use((service) => service.markShipped(input, actor))),
  markDelivered: (input) =>
    withActor((actor) => OrderService.use((service) => service.markDelivered(input, actor))),
  listPackingQueue: (input) =>
    withActor((actor) => OrderService.use((service) => service.listPackingQueue(input, actor))),
  markOrderReadyToPack: (input) =>
    withActor((actor) => OrderService.use((service) => service.markOrderReadyToPack(input, actor))),
  setPackingTick: (input) =>
    withActor((actor) => OrderService.use((service) => service.setPackingTick(input, actor))),
  flagPackingShortage: (input) =>
    withActor((actor) => OrderService.use((service) => service.flagPackingShortage(input, actor))),
  countStock: (input) =>
    withCatalogPurge(
      withActor((actor) => StockService.use((service) => service.countStock(input, actor))),
    ),
  receiveStock: (input) =>
    withCatalogPurge(
      withActor((actor) => StockService.use((service) => service.receiveStock(input, actor))),
    ),
  listProducts: (input) =>
    withActor((actor) => CatalogService.use((service) => service.listProducts(input, actor))),
  browseProducts: (input) =>
    withActor((actor) => CatalogService.use((service) => service.browseProducts(input, actor))),
  getProduct: (input) =>
    withActor((actor) => CatalogService.use((service) => service.getProduct(input, actor))),
  setPrice: (input) =>
    withCatalogPurge(
      withActor((actor) => CatalogService.use((service) => service.setPrice(input, actor))),
    ),
  createProduct: (input) =>
    withCatalogPurge(
      withActor((actor) => CatalogService.use((service) => service.createProduct(input, actor))),
    ),
  updateProduct: (input) =>
    withCatalogPurge(
      withActor((actor) => CatalogService.use((service) => service.updateProduct(input, actor))),
    ),
  uploadProductImage: ({ data }) => withActor(() => uploadProductImage(data)),
  listCustomers: (input) => withActor(() => listCustomers(input)),
  getCustomer: ({ customerId }) => withActor(() => getCustomer(customerId)),
  listBrands: () => withActor(() => listBrands()),
  saveBrand: (input) => withCatalogPurge(withActor(() => saveBrand(input))),
  listCategories: () => withActor(() => listCategories()),
  saveCategory: (input) => withCatalogPurge(withActor(() => saveCategory(input))),
  listRestockWaitlist: (input) => withActor(() => listRestockWaitlist(input)),
  archiveProduct: (input) =>
    withCatalogPurge(
      withActor((actor) => CatalogService.use((service) => service.archiveProduct(input, actor))),
    ),
  catalogOptions: (input) =>
    withActor((actor) => CatalogService.use((service) => service.catalogOptions(input, actor))),
  recordPayment: (input) =>
    withCatalogPurge(
      withActor((actor) => PaymentService.use((service) => service.recordPayment(input, actor))),
    ),
  listUnmatchedKhanCredits: (input) =>
    withActor((actor) =>
      PaymentService.use((service) => service.listUnmatchedKhanCredits(input, actor)),
    ),
  assignKhanCredit: (input) =>
    withCatalogPurge(
      withActor((actor) => PaymentService.use((service) => service.assignKhanCredit(input, actor))),
    ),
  createPaymentLink: (input) =>
    withActor((actor) => PaymentService.use((service) => service.createPaymentLink(input, actor))),
  dispatchTuBatch: (input) =>
    withActor((actor) => DeliveryService.use((service) => service.dispatchTuBatch(input, actor))),
  releaseTuDispatch: (input) =>
    withActor((actor) => DeliveryService.use((service) => service.releaseTuDispatch(input, actor))),
  handoffToCourier: (input) =>
    withActor((actor) => DeliveryService.use((service) => service.handoffToCourier(input, actor))),
  collectCourierCash: (input) =>
    withActor((actor) =>
      DeliveryService.use((service) => service.collectCourierCash(input, actor)),
    ),
  listBatches: (input) =>
    withActor((actor) => SupplyService.use((service) => service.listBatches(input, actor))),
  getBatch: (input) =>
    withActor((actor) => SupplyService.use((service) => service.getBatch(input, actor))),
  receiveBatch: (input) =>
    withCatalogPurge(
      withActor((actor) => SupplyService.use((service) => service.receiveBatch(input, actor))),
    ),
  closeBatch: (input) =>
    withActor((actor) => SupplyService.use((service) => service.closeBatch(input, actor))),
  startDraft: ({ source }) => withActor(() => startDraft(source)),
  getDraft: ({ draftId }) => withActor(() => getDraft(draftId)),
  storeConfig: () => loadStoreConfig(),
  subscribeRestockWaitlist: (input) => subscribeRestockWaitlist(input),
  listStoreCatalog: () => readCachedCatalog(),
  getStoreProduct: ({ slug }) => readCachedProduct(slug),
  searchStoreProducts: ({ query }) => readCachedSearch(query),
  logStoreSearch: (input) => logStoreSearch(input),
  placeStoreOrder: (input) =>
    withCatalogPurge(StorefrontSecret.use((secret) => placeStoreOrder(input, secret))),
  resolvePaymentLink: ({ code }) =>
    StorefrontSecret.use((secret) => resolvePaymentLink(code, secret)),
  resolveOrderTracking: ({ token }) =>
    StorefrontSecret.use((secret) => resolveOrderTracking(token, secret)),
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
