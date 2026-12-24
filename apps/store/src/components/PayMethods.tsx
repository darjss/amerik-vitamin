import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import type { PayMethod } from "../lib/checkout-form";
import { FACEBOOK_PAGE_URL } from "../lib/seo";
import { TextLink } from "../ui/Button";

function MethodCard(props: {
  method: PayMethod;
  checked: boolean;
  logo: string;
  name: string;
  onSelect: (method: PayMethod) => void;
  children: JSX.Element;
}) {
  return (
    <button
      type="button"
      role="radio"
      data-method={props.method}
      aria-checked={props.checked ? "true" : "false"}
      class="flex min-h-19 w-full items-center gap-3.5 rounded-cloth border-3 border-line bg-surface px-4 py-3 text-left transition duration-200 ease-spring active:scale-98 aria-checked:border-thread aria-checked:bg-butter-soft"
      onClick={() => props.onSelect(props.method)}
    >
      <img src={props.logo} alt="" width={44} height={44} class="size-11 rounded-cloth" />
      <span class="text-sm leading-snug">
        <b class="block text-lg font-bold tracking-tight">{props.name}</b>
        {props.children}
      </span>
    </button>
  );
}

export function TransferByFacebook() {
  return (
    <p class="text-base">
      Дансаар шилжүүлэх бол{" "}
      <TextLink href={FACEBOOK_PAGE_URL} target="_blank" rel="noopener noreferrer">
        Facebook-ээр
      </TextLink>{" "}
      дансаа аваарай.
    </p>
  );
}

export function PayMethods(props: {
  method: PayMethod;
  transfer: boolean;
  onSelect: (method: PayMethod) => void;
}) {
  return (
    <div class="grid gap-2" role="radiogroup" aria-label="Төлбөрийн хэлбэр">
      <Show when={props.transfer}>
        <MethodCard
          method="transfer"
          checked={props.method === "transfer"}
          logo="/banks/khaan.webp"
          name="Дансаар шилжүүлэх"
          onSelect={(method) => props.onSelect(method)}
        >
          Хаан банкны данс. Аль ч банкнаас шилжүүлж болно.
        </MethodCard>
      </Show>
      <MethodCard
        method="qpay"
        checked={props.method === "qpay"}
        logo="/banks/qpay.webp"
        name="QPay"
        onSelect={(method) => props.onSelect(method)}
      >
        Банкны апп шууд нээгдэнэ. QR код бас бий.
      </MethodCard>
      <Show when={!props.transfer}>
        <TransferByFacebook />
      </Show>
    </div>
  );
}
