import type { Api, ProductId } from "@amerik/contracts";
import type * as Rpc from "effect/rpc/Rpc";
import type * as RpcGroup from "effect/rpc/RpcGroup";

type StoreOperation =
  | "placeStoreOrder"
  | "resolvePaymentLink"
  | "createQPayForLink"
  | "resolveOrderTracking"
  | "findOrder"
  | "subscribeRestockWaitlist";

export type StoreError = Rpc.Error<
  Extract<RpcGroup.Rpcs<typeof Api>, { readonly _tag: StoreOperation }>
>;

export type FailureAction =
  | { readonly kind: "retry" }
  | { readonly kind: "fixInput" }
  | { readonly kind: "acceptPrice" }
  | { readonly kind: "setQuantity"; readonly productId: ProductId; readonly quantity: number }
  | { readonly kind: "removeLine"; readonly productId: ProductId }
  | { readonly kind: "payByTransfer" }
  | { readonly kind: "viewOrder" }
  | { readonly kind: "contact" }
  | { readonly kind: "shop" };

export type StoreFailure = {
  readonly tag: StoreError["_tag"] | "InvalidInput" | "ServerDown" | "Offline";
  readonly text: string;
  readonly action: FailureAction;
};

export const isLinkClosed = ({ tag }: StoreFailure) =>
  tag === "PaymentLinkExpired" || tag === "PaymentLinkNotFound";

const OFFLINE: StoreFailure = {
  tag: "Offline",
  text: "Холболт тасарлаа. Интернэтээ шалгаад дахин оролдоно уу.",
  action: { kind: "retry" },
};

export const replyOrOffline = <A>(call: Promise<A>) =>
  call.catch((error) => {
    console.warn("The store server did not reply", error);

    return { ok: false as const, failure: OFFLINE };
  });
