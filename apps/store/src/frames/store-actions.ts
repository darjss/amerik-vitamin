"use server";

import {
  AdMatch,
  FacebookCookie,
  PlaceStoreOrder,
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
import { getRequestEvent } from "@solidjs/web";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as Cookies from "effect/http/Cookies";

import { ApiClient } from "@amerik/sdk";
import { runServerExit } from "../api/server-rpc";
import { fetchStoreCatalog } from "../api/store-read";
import { bundleLineUnitPrice, isOrderPaid } from "../lib/store-format";
import { isBeforeCutoffNow, isIsoExpiredNow, serverFailureText } from "./server-time";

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
  | { readonly ok: false; readonly message: string };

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
    : { ok: false, message: serverFailureText(exit.cause) };
}

export async function orderPhotosAction(ids: ReadonlyArray<ProductId>) {
  const { products } = await fetchStoreCatalog();

  return products
    .filter((product) => ids.includes(product.id))
    .map((product) => ({ id: product.id, image: product.images[0] ?? null }));
}

export type PlaceStoreOrderActionInput = {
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
  | { readonly ok: false; readonly message: string };

const readAdMatch = () => {
  const headers = getRequestEvent()?.request.headers;
  const cookies = Cookies.parseHeader(headers?.get("cookie") ?? "");

  const facebookCookie = (name: "_fbp" | "_fbc") =>
    Option.getOrUndefined(Schema.decodeUnknownOption(FacebookCookie)(cookies[name]));

  return Option.getOrUndefined(
    Schema.decodeUnknownOption(AdMatch)({
      ipAddress: headers?.get("cf-connecting-ip"),
      userAgent: headers?.get("user-agent")?.slice(0, 512),
      fbp: facebookCookie("_fbp"),
      fbc: facebookCookie("_fbc"),
    }),
  );
};

export async function placeStoreOrderAction(
  input: PlaceStoreOrderActionInput,
): Promise<PlaceStoreOrderActionResult> {
  const payload = {
    phone: input.phone,
    name: input.name ?? undefined,
    fulfillment: input.fulfillment,
    address: input.address ?? undefined,
    notes: input.notes ?? undefined,
    deliveryZone: input.deliveryZone ?? undefined,
    lines: input.lines,
    adMatch: readAdMatch(),
  };

  const exit = await runServerExit(
    Effect.gen(function* submitOrder() {
      const decoded = yield* Schema.decodeUnknownEffect(PlaceStoreOrder)(payload);

      return yield* ApiClient.use((api) => api.placeStoreOrder(decoded));
    }),
  );

  return Exit.isSuccess(exit)
    ? { ok: true, order: exit.value }
    : { ok: false, message: serverFailureText(exit.cause) };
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
      readonly message: string;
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
          Predicate.isTagged("PaymentLinkNotFound"),
        ),
        message: serverFailureText(exit.cause),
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
  | { readonly ok: false; readonly message: string };

export async function createQPayForLinkAction(code: string): Promise<CreateQPayActionResult> {
  const exit = await runServerExit(ApiClient.use((api) => api.createQPayForLink({ code })));

  return Exit.isSuccess(exit)
    ? { ok: true, invoice: exit.value }
    : {
        ok: false,
        message: serverFailureText(
          exit.cause,
          "QPay түр ажиллахгүй байна. Доорх Хаан банкны дансаар шилжүүлнэ үү.",
        ),
      };
}

export type LoadPayPageActionResult =
  | {
      readonly ok: true;
      readonly data: ResolvedPaymentLink;
      readonly beforeCutoff: boolean;
      readonly expired: boolean;
      readonly qpayInvoice: QPayInvoiceView | undefined;
      readonly qpayError: string | undefined;
    }
  | {
      readonly ok: false;
      readonly notFound: boolean;
      readonly message: string;
    };

export async function loadPayPageAction(code: string): Promise<LoadPayPageActionResult> {
  const resolved = await resolvePaymentLinkAction(code);

  const payable =
    resolved.ok &&
    !resolved.expired &&
    resolved.data.order.status === "new" &&
    resolved.data.order.balance > 0;

  const qpayResult = payable ? await createQPayForLinkAction(code) : undefined;

  return resolved.ok
    ? {
        ok: true,
        data: resolved.data,
        beforeCutoff: resolved.beforeCutoff,
        expired: resolved.expired,
        qpayInvoice: qpayResult?.ok ? qpayResult.invoice : undefined,
        qpayError: qpayResult && !qpayResult.ok ? qpayResult.message : undefined,
      }
    : resolved;
}

export type ResolveOrderTrackingActionResult =
  | {
      readonly ok: true;
      readonly data: ResolvedOrderTracking;
      readonly beforeCutoff: boolean;
    }
  | {
      readonly ok: false;
      readonly message: string;
    };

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
    : { ok: false, message: serverFailureText(exit.cause) };
}
