import { Show } from "solid-js";

import type { PayMethod } from "../lib/checkout-form";
import { FACEBOOK_PAGE_URL } from "../lib/seo";

export function PayMethods(props: {
  method: PayMethod;
  transfer: boolean;
  onSelect: (method: PayMethod) => void;
}) {
  return (
    <div class="grid gap-2" role="radiogroup" aria-label="Төлбөрийн хэлбэр">
      <Show when={props.transfer}>
        <button
          type="button"
          role="radio"
          class="method"
          data-method="transfer"
          aria-checked={props.method === "transfer" ? "true" : "false"}
          onClick={() => props.onSelect("transfer")}
        >
          <img src="/banks/khaan.webp" alt="" width={44} height={44} />
          <span>
            <b>Дансаар шилжүүлэх</b>
            Хаан банкны данс. Аль ч банкнаас шилжүүлж болно.
          </span>
        </button>
      </Show>
      <button
        type="button"
        role="radio"
        class="method"
        data-method="qpay"
        aria-checked={props.method === "qpay" ? "true" : "false"}
        onClick={() => props.onSelect("qpay")}
      >
        <img src="/banks/qpay.webp" alt="" width={44} height={44} />
        <span>
          <b>QPay</b>
          Банкны апп шууд нээгдэнэ. QR код бас бий.
        </span>
      </button>
      <Show when={!props.transfer}>
        <p class="text-[15px]">
          Дансаар шилжүүлэх бол{" "}
          <a class="stitch" href={FACEBOOK_PAGE_URL} target="_blank" rel="noopener noreferrer">
            Facebook-ээр
          </a>{" "}
          дансаа аваарай.
        </p>
      </Show>
    </div>
  );
}
