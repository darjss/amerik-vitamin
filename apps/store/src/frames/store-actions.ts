"use server";

import { PlaceStoreOrder, WaitlistSubscribeInput } from "@amerik/contracts";
import type {
  DeliveryZone,
  Fulfillment,
  PlaceStoreOrderResult,
  ProductId,
  QPayInvoiceView,
  ResolvedPaymentLink,
  StoreConfigView,
} from "@amerik/contracts";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";

import { ApiClient } from "../api/client";
import { runServerEffect, runServerExit } from "../api/server-rpc";
import { isBeforeCutoffNow, isIsoExpiredNow, serverFailureText } from "./server-time";

export type StoreConfigPayload = {
  readonly config: StoreConfigView;
  readonly beforeCutoff: boolean;
};

export async function getStoreConfigAction(): Promise<StoreConfigPayload> {
  return await runServerEffect(
    Effect.gen(function* loadConfig() {
      const config = yield* ApiClient.use((api) => api.storeConfig());
      const beforeCutoff = yield* isBeforeCutoffNow(config);

      return { config, beforeCutoff };
    }),
  );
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
      const beforeCutoff = yield* isBeforeCutoffNow(data.storeConfig);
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
