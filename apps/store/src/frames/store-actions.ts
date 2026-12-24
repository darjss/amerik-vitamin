"use server";

import {
  PaymentLinkExpired,
  PlaceStoreOrder,
  PriceChanged,
  WaitlistSubscribeInput,
} from "@amerik/contracts";
import type {
  DeliveryZone,
  Fulfillment,
  PlaceStoreOrderResult,
  ProductId,
  QPayInvoiceView,
  ResolvedOrderTracking,
  ResolvedPaymentLink,
  StoreConfigView,
} from "@amerik/contracts";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";

import { ApiClient } from "@amerik/sdk";
import { getRequestEvent } from "@solidjs/web";
import { describeFailure, runServerExit } from "../api/server-rpc";
import { fetchStoreCatalog } from "../api/store-read";
import { filledGoals, inCollection } from "../lib/collections";
import { SHOP_LINKS } from "../lib/navigation";
import { FRAME_CACHE_CONTROL } from "../lib/seo";
import { bundleLineUnitPrice, isOrderPaid } from "../lib/store-format";
import type { StoreFailure } from "../lib/store-failure";
import { isLinkClosed } from "../lib/store-failure";
import { isBeforeCutoffNow, isIsoExpiredNow } from "./server-time";

export type StoreConfigPayload = {
  readonly config: StoreConfigView;
  readonly beforeCutoff: boolean;
};

export async function getStoreConfigAction(): Promise<StoreConfigPayload> {
  const { storeConfig: config } = await fetchStoreCatalog();

  return { config, beforeCutoff: isBeforeCutoffNow(config) };
}

export type WaitlistActionInput = {
  readonly productId: ProductId;
  readonly phone: string;
};

export type WaitlistActionResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly failure: StoreFailure };

export async function subscribeWaitlistAction(
  input: WaitlistActionInput,
): Promise<WaitlistActionResult> {
  const exit = await runServerExit(
    Effect.gen(function* subscribe() {
      const decoded = yield* Schema.decodeUnknownEffect(WaitlistSubscribeInput)(input);
      yield* ApiClient.use((api) => api.subscribeRestockWaitlist(decoded));
    }),
  );

  return Exit.isSuccess(exit)
    ? { ok: true }
    : { ok: false, failure: await describeFailure(exit.cause) };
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
  const headers = getRequestEvent()?.response.headers;

  headers?.set("Cache-Tag", "catalog");
  headers?.set("Cache-Control", FRAME_CACHE_CONTROL);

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

export type PlaceStoreOrderActionInput = {
  readonly orderKey: string;
  readonly expectedTotal: number;
  readonly phone: string;
  readonly name?: string | null;
  readonly fulfillment: Fulfillment;
  readonly address?: string | null;
  readonly notes?: string | null;
  readonly deliveryZone?: DeliveryZone | null;
  readonly lines: ReadonlyArray<{
    readonly productId: ProductId;
    readonly quantity: number;
  }>;
};

export type PlaceStoreOrderActionResult =
  | { readonly ok: true; readonly order: PlaceStoreOrderResult }
  | {
      readonly ok: false;
      readonly message: string;
      readonly failure: StoreFailure;
      readonly changed?: {
        readonly total: number;
        readonly config: StoreConfigView | undefined;
        readonly prices: ReadonlyArray<{ readonly id: ProductId; readonly price: number }>;
      };
    };

const readChangedPrices = async (total: number, lines: PlaceStoreOrderActionInput["lines"]) => {
  const catalog = await fetchStoreCatalog().catch((error) => {
    console.warn("Changed prices could not be read", { error });

    return undefined;
  });

  const ordered = new Set(lines.map(({ productId }) => productId));

  return {
    total,
    config: catalog?.storeConfig,
    prices: (catalog?.products ?? [])
      .filter(({ id }) => ordered.has(id))
      .map(({ id, price }) => ({ id, price })),
  };
};

export async function placeStoreOrderAction(
  input: PlaceStoreOrderActionInput,
): Promise<PlaceStoreOrderActionResult> {
  const payload = {
    orderKey: input.orderKey,
    expectedTotal: input.expectedTotal,
    phone: input.phone,
    name: input.name ?? undefined,
    fulfillment: input.fulfillment,
    address: input.address ?? undefined,
    notes: input.notes ?? undefined,
    deliveryZone: input.deliveryZone ?? undefined,
    lines: input.lines,
  };

  const exit = await runServerExit(
    Effect.gen(function* submitOrder() {
      const decoded = yield* Schema.decodeUnknownEffect(PlaceStoreOrder)(payload);

      return yield* ApiClient.use((api) => api.placeStoreOrder(decoded));
    }),
  );

  const failed = (failure: StoreFailure) => ({ message: failure.text, failure });

  return Exit.isSuccess(exit)
    ? { ok: true, order: exit.value }
    : {
        ok: false,
        ...failed(await describeFailure(exit.cause)),
        changed: await Option.match(
          Option.filter(Cause.findErrorOption(exit.cause), Schema.is(PriceChanged)),
          {
            onNone: () => undefined,
            onSome: ({ total }) => readChangedPrices(total, input.lines),
          },
        ),
      };
}

export type ResolvePaymentLinkActionResult =
  | {
      readonly ok: true;
      readonly data: ResolvedPaymentLink;
      readonly beforeCutoff: boolean;
      readonly expired: boolean;
    }
  | {
      readonly ok: false;
      readonly notFound: boolean;
      readonly paidBeforeExpiry: number | undefined;
      readonly failure: StoreFailure;
    };

export async function resolvePaymentLinkAction(
  code: string,
): Promise<ResolvePaymentLinkActionResult> {
  const exit = await runServerExit(
    Effect.gen(function* loadPaymentLink() {
      const data = yield* ApiClient.use((api) => api.resolvePaymentLink({ code }));
      const beforeCutoff = isBeforeCutoffNow(data.storeConfig);
      const expired = yield* isIsoExpiredNow(data.expiresAt);

      return { data, beforeCutoff, expired };
    }),
  );

  return Exit.isSuccess(exit)
    ? {
        ok: true,
        data: exit.value.data,
        beforeCutoff: exit.value.beforeCutoff,
        expired: exit.value.expired,
      }
    : {
        ok: false,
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
        failure: await describeFailure(exit.cause),
      };
}

export type UnpaidOrderCheckInput = Pick<PlaceStoreOrderActionInput, "fulfillment" | "lines"> & {
  readonly code: string;
};

export async function isUnpaidOrderCurrentAction(input: UnpaidOrderCheckInput): Promise<boolean> {
  const [link, catalog] = await Promise.all([
    resolvePaymentLinkAction(input.code),
    fetchStoreCatalog(),
  ]);

  const config = catalog.storeConfig;
  const deliveryFee = input.fulfillment === "pickup" ? 0 : config.deliveryFee;

  const wouldOrderTheSame = (order: ResolvedPaymentLink["order"]) =>
    order.status === "new" &&
    order.fulfillment === input.fulfillment &&
    order.deliveryFee === deliveryFee &&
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

export type CreateQPayActionResult =
  | { readonly ok: true; readonly invoice: QPayInvoiceView }
  | { readonly ok: false; readonly failure: StoreFailure };

export async function createQPayForLinkAction(code: string): Promise<CreateQPayActionResult> {
  const exit = await runServerExit(ApiClient.use((api) => api.createQPayForLink({ code })));

  return Exit.isSuccess(exit)
    ? { ok: true, invoice: exit.value }
    : { ok: false, failure: await describeFailure(exit.cause) };
}

export type LoadPayPageActionResult =
  | {
      readonly ok: true;
      readonly data: ResolvedPaymentLink;
      readonly beforeCutoff: boolean;
      readonly expired: boolean;
      readonly qpayInvoice: QPayInvoiceView | undefined;
      readonly qpayFailure: StoreFailure | undefined;
    }
  | { readonly ok: false; readonly failure: StoreFailure };

export async function loadPayPageAction(code: string): Promise<LoadPayPageActionResult> {
  const resolved = await resolvePaymentLinkAction(code);

  const payable =
    resolved.ok &&
    !resolved.expired &&
    resolved.data.order.status === "new" &&
    resolved.data.order.balance > 0;

  const qpayResult = payable ? await createQPayForLinkAction(code) : undefined;

  const qpayFailure = qpayResult && !qpayResult.ok ? qpayResult.failure : undefined;

  return qpayFailure && isLinkClosed(qpayFailure)
    ? { ok: false, failure: qpayFailure }
    : resolved.ok
      ? {
          ok: true,
          data: resolved.data,
          beforeCutoff: resolved.beforeCutoff,
          expired: resolved.expired,
          qpayInvoice: qpayResult?.ok ? qpayResult.invoice : undefined,
          qpayFailure,
        }
      : resolved;
}

export type ResolveOrderTrackingActionResult =
  | {
      readonly ok: true;
      readonly data: ResolvedOrderTracking;
      readonly beforeCutoff: boolean;
    }
  | { readonly ok: false; readonly failure: StoreFailure };

export async function resolveOrderTrackingAction(
  token: string,
): Promise<ResolveOrderTrackingActionResult> {
  const exit = await runServerExit(
    Effect.gen(function* loadTracking() {
      const data = yield* ApiClient.use((api) => api.resolveOrderTracking({ token }));
      const beforeCutoff = isBeforeCutoffNow(data.storeConfig);

      return { data, beforeCutoff };
    }),
  );

  return Exit.isSuccess(exit)
    ? { ok: true, data: exit.value.data, beforeCutoff: exit.value.beforeCutoff }
    : { ok: false, failure: await describeFailure(exit.cause) };
}
