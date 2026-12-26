"use server";

import {
  FindOrder,
  PaymentLinkExpired,
  PlaceStoreOrder,
  PriceChanged,
  SHOPPER_IP_HEADER,
  WaitlistSubscribeInput,
} from "@amerik/contracts";
import type { DeliveryZone, ProductId, ResolvedPaymentLink } from "@amerik/contracts";
import { getRequestEvent } from "@solidjs/web";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";

import { StoreClient } from "../api/binding";
import { describeFailure, runServerExit } from "../api/server-rpc";
import { cacheFrame, fetchCatalogIfUp, fetchStoreCatalog } from "../api/store-read";
import { bundleLineUnitPrice } from "../lib/bundle-price";
import { toCartProductSeed } from "../lib/cart";
import { filledGoals, inCollection } from "../lib/collections";
import { SHOP_LINKS } from "../lib/navigation";
import { isOrderPaid } from "../lib/store-format";
import { isLinkClosed } from "../lib/store-failure";
import { isBeforeCutoffNow, isIsoExpiredNow } from "./server-time";

const failed = async (...[cause]: Parameters<typeof describeFailure>) => ({
  ok: false as const,
  failure: await describeFailure(cause),
});

export async function getStoreConfigAction() {
  const { storeConfig: config } = await fetchStoreCatalog();

  return { config, beforeCutoff: isBeforeCutoffNow(config) };
}

export async function subscribeWaitlistAction(input: typeof WaitlistSubscribeInput.Encoded) {
  const exit = await runServerExit(
    Effect.gen(function* subscribe() {
      const decoded = yield* Schema.decodeUnknownEffect(WaitlistSubscribeInput)(input);
      yield* StoreClient.use((api) => api.subscribeRestockWaitlist(decoded));
    }),
  );

  return Exit.isSuccess(exit) ? { ok: true as const } : failed(exit.cause);
}

export async function orderPhotosAction(ids: ReadonlyArray<ProductId>) {
  const { products } = await fetchStoreCatalog();

  return products
    .filter((product) => ids.includes(product.id))
    .map((product) => ({ id: product.id, image: product.images[0] ?? null }));
}

const PHOTO_SHELVES = ["b12", "zinc", "collagen", "kids"] as const;

export async function menuShelves() {
  const { products } = await fetchStoreCatalog();

  cacheFrame("catalog");

  const photoOf = (shelf: string) => ({
    href: `/c/${shelf}`,
    image: products.find(
      (product) => product.stock !== 0 && product.images.length > 0 && inCollection(product, shelf),
    )?.images[0],
  });

  return {
    goals: filledGoals(products)
      .filter((goal) => !SHOP_LINKS.some((link) => link.href === `/c/${goal.slug}`))
      .map(({ slug, name, art }) => ({ ...photoOf(slug), label: name, art })),
    photos: PHOTO_SHELVES.map(photoOf),
  };
}

export async function readBasketAction(productIds: ReadonlyArray<ProductId>) {
  const exit = await runServerExit(StoreClient.use((api) => api.readBasket({ productIds })));

  return Exit.isSuccess(exit)
    ? { ok: true as const, products: exit.value.map(toCartProductSeed) }
    : failed(exit.cause);
}

export async function findOrderAction(input: typeof FindOrder.Encoded) {
  const shopperIp = getRequestEvent()?.request.headers.get("cf-connecting-ip");

  const exit = await runServerExit(
    Effect.gen(function* searchOrder() {
      const decoded = yield* Schema.decodeUnknownEffect(FindOrder)(input);

      return yield* StoreClient.use((api) =>
        api.findOrder(decoded, { headers: shopperIp ? { [SHOPPER_IP_HEADER]: shopperIp } : {} }),
      );
    }),
  );

  return Exit.isSuccess(exit)
    ? { ok: true as const, token: exit.value.trackingToken }
    : failed(exit.cause);
}

export type PlaceStoreOrderActionInput = {
  readonly orderKey: string;
  readonly expectedTotal: number;
  readonly phone: string;
  readonly name?: string | null;
  readonly address?: string | null;
  readonly notes?: string | null;
  readonly deliveryZone?: DeliveryZone | null;
  readonly lines: ReadonlyArray<{
    readonly productId: ProductId;
    readonly quantity: number;
  }>;
};

const readChangedPrices = async (total: number, lines: PlaceStoreOrderActionInput["lines"]) => {
  const catalog = await fetchCatalogIfUp("Changed prices could not be read");
  const ordered = new Set(lines.map(({ productId }) => productId));

  return {
    total,
    config: catalog?.storeConfig,
    prices: (catalog?.products ?? [])
      .filter(({ id }) => ordered.has(id))
      .map(({ id, price }) => ({ id, price })),
  };
};

export async function placeStoreOrderAction(input: PlaceStoreOrderActionInput) {
  const payload = {
    orderKey: input.orderKey,
    expectedTotal: input.expectedTotal,
    phone: input.phone,
    name: input.name ?? undefined,
    fulfillment: "courier",
    address: input.address ?? undefined,
    notes: input.notes ?? undefined,
    deliveryZone: input.deliveryZone ?? undefined,
    lines: input.lines,
  };

  const exit = await runServerExit(
    Effect.gen(function* submitOrder() {
      const decoded = yield* Schema.decodeUnknownEffect(PlaceStoreOrder)(payload);

      return yield* StoreClient.use((api) => api.placeStoreOrder(decoded));
    }),
  );

  return Exit.isSuccess(exit)
    ? { ok: true as const, order: exit.value }
    : {
        ...(await failed(exit.cause)),
        changed: await Option.match(
          Option.filter(Cause.findErrorOption(exit.cause), Schema.is(PriceChanged)),
          {
            onNone: () => undefined,
            onSome: ({ total }) => readChangedPrices(total, input.lines),
          },
        ),
      };
}

export async function resolvePaymentLinkAction(code: string) {
  const exit = await runServerExit(
    Effect.gen(function* loadPaymentLink() {
      const data = yield* StoreClient.use((api) => api.resolvePaymentLink({ code }));
      const beforeCutoff = isBeforeCutoffNow(data.storeConfig);
      const expired = yield* isIsoExpiredNow(data.expiresAt);

      return { data, beforeCutoff, expired };
    }),
  );

  return Exit.isSuccess(exit)
    ? { ok: true as const, ...exit.value }
    : {
        ...(await failed(exit.cause)),
        notFound: Option.exists(
          Cause.findErrorOption(exit.cause),
          Predicate.or(
            Predicate.isTagged("PaymentLinkNotFound"),
            Predicate.isTagged("PaymentLinkExpired"),
          ),
        ),
        paidBeforeExpiry: Option.match(
          Option.filter(Cause.findErrorOption(exit.cause), Schema.is(PaymentLinkExpired)),
          { onNone: () => undefined, onSome: ({ paid }) => paid },
        ),
      };
}

export async function isUnpaidOrderCurrentAction(
  input: Pick<PlaceStoreOrderActionInput, "lines"> & { readonly code: string },
) {
  const [link, catalog] = await Promise.all([
    resolvePaymentLinkAction(input.code),
    fetchStoreCatalog(),
  ]);

  const config = catalog.storeConfig;

  const wouldOrderTheSame = (order: ResolvedPaymentLink["order"]) =>
    order.status === "new" &&
    order.fulfillment === "courier" &&
    order.deliveryFee === config.deliveryFee &&
    order.lines.length === input.lines.length &&
    input.lines.every(({ productId, quantity }) => {
      const product = catalog.products.find((entry) => entry.id === productId);
      const line = order.lines.find((entry) => entry.productId === productId);

      return (
        product !== undefined &&
        line !== undefined &&
        line.quantity === quantity &&
        (product.stock === null || product.stock >= quantity) &&
        line.unitPrice === bundleLineUnitPrice(product.price, quantity, config)
      );
    });

  return (
    link.ok &&
    (isOrderPaid(link.data.order) || (!link.expired && wouldOrderTheSame(link.data.order)))
  );
}

export async function createQPayForLinkAction(code: string) {
  const exit = await runServerExit(StoreClient.use((api) => api.createQPayForLink({ code })));

  return Exit.isSuccess(exit) ? { ok: true as const, invoice: exit.value } : failed(exit.cause);
}

export async function loadPayPageAction(code: string) {
  const resolved = await resolvePaymentLinkAction(code);

  const payable =
    resolved.ok &&
    !resolved.expired &&
    resolved.data.order.status === "new" &&
    resolved.data.order.balance > 0;

  const qpayResult = payable ? await createQPayForLinkAction(code) : undefined;

  const qpayFailure = qpayResult && !qpayResult.ok ? qpayResult.failure : undefined;

  return qpayFailure && isLinkClosed(qpayFailure)
    ? { ok: false as const, failure: qpayFailure }
    : resolved.ok
      ? {
          ...resolved,
          qpayInvoice: qpayResult?.ok ? qpayResult.invoice : undefined,
          qpayFailure,
        }
      : resolved;
}

export async function resolveOrderTrackingAction(token: string) {
  const exit = await runServerExit(StoreClient.use((api) => api.resolveOrderTracking({ token })));

  return Exit.isSuccess(exit) ? { ok: true as const, data: exit.value } : failed(exit.cause);
}
