import type { QPayInvoiceView } from "@amerik/contracts";
import { createSignal, For, Show } from "solid-js";

import type { RankedBankApp } from "../lib/mongolia";
import { Button, ButtonLink } from "../ui/Button";
import { Patch } from "../ui/Patch";
import { Heading } from "../ui/Text";

function BankBadge(props: { app: RankedBankApp }) {
  const [broken, setBroken] = createSignal(false);

  return (
    <Show
      when={!broken() && props.app.logo}
      fallback={
        <span
          class="flex h-7 w-7 shrink-0 items-center justify-center rounded-cloth text-xs font-bold text-surface bg-(--bank)"
          style={{ "--bank": props.app.color }}
        >
          {props.app.short}
        </span>
      }
    >
      {(src) => (
        <img
          src={src()}
          alt=""
          width={28}
          height={28}
          loading="lazy"
          decoding="async"
          onError={() => setBroken(true)}
          class="h-7 w-7 shrink-0 rounded-cloth border border-line bg-surface object-cover"
        />
      )}
    </Show>
  );
}

export type HandoffState =
  | { readonly status: "idle" }
  | { readonly status: "opening"; readonly bank: string }
  | { readonly status: "opened"; readonly bank: string }
  | { readonly status: "failed"; readonly bank: string };

const formatQrSrc = (raw: string) =>
  raw.startsWith("data:") || raw.startsWith("http://") || raw.startsWith("https://")
    ? raw
    : `data:image/png;base64,${raw}`;

export function PayQPaySection(props: {
  orderNumber: number;
  qpayBusy: boolean;
  qpayError: string | undefined;
  qpayInvoice: QPayInvoiceView | undefined;
  rankedApps: ReadonlyArray<RankedBankApp>;
  handoff: HandoffState;
  onRetry: () => void;
  onBankTap: (bankLabel: string) => void;
  transfer: boolean;
  onUseTransfer: () => void;
  onScrollToQr: () => void;
  qrRef: (el: HTMLDivElement) => void;
}) {
  const openingBank = () => (props.handoff.status === "opening" ? props.handoff.bank : undefined);
  const openedBank = () => (props.handoff.status === "opened" ? props.handoff.bank : undefined);
  const failedBank = () => (props.handoff.status === "failed" ? props.handoff.bank : undefined);

  return (
    <Patch>
      <div class="flex items-center justify-between gap-2">
        <Heading size="section">QPay</Heading>
        <Show when={props.qpayBusy}>
          <span class="text-base text-ink-muted">Ачаалж байна...</span>
        </Show>
      </div>

      <Show when={openingBank()}>
        {(bank) => (
          <div class="space-y-2 rounded-cloth bg-butter-soft p-3">
            <b>{bank()}</b> апп нээж байна...
          </div>
        )}
      </Show>

      <Show when={openedBank()}>
        {(bank) => (
          <div class="space-y-2 rounded-cloth bg-butter-soft p-3">
            <b>{bank()}</b> апп нээгдлээ. Төлсний дараа буцаж ормогц энэ хуудас автоматаар
            шинэчлэгдэнэ.
          </div>
        )}
      </Show>

      <Show when={failedBank()}>
        {(bank) => (
          <div role="alert" class="space-y-2 rounded-cloth bg-butter-soft p-3">
            <div class="font-bold">{bank()} апп нээгдсэнгүй</div>
            <p class="text-base text-ink-muted">
              Facebook доторх хөтчөөс банкны апп нээгдэхгүй байх тохиолдол бий. QR кодоо хадгалаад
              банкны аппаараа уншуулаарай.
            </p>
            <div class="flex flex-wrap gap-2">
              <Show when={props.transfer}>
                <Button tone="ink" onClick={props.onUseTransfer} class="flex-1">
                  Дансаар шилжүүлэх
                </Button>
              </Show>
              <Button tone="ink" onClick={props.onScrollToQr}>
                QR код харах
              </Button>
            </div>
          </div>
        )}
      </Show>

      <Show when={props.qpayError}>
        {(message) => (
          <div class="space-y-2 rounded-cloth bg-butter-soft p-3">
            <p class="text-base">{message()}</p>
            <Button tone="ink" disabled={props.qpayBusy} onClick={props.onRetry}>
              {props.qpayBusy ? "Уншиж байна..." : "QPay дахин ачаалах"}
            </Button>
          </div>
        )}
      </Show>

      <Show
        when={props.qpayInvoice}
        fallback={
          <Show when={!props.qpayError}>
            <div class="space-y-2">
              <div class="basting h-12" />
              <div class="grid grid-cols-2 gap-2">
                <div class="basting h-12" />
                <div class="basting h-12" />
              </div>
            </div>
          </Show>
        }
      >
        {(invoice) => (
          <div class="space-y-3">
            <Show when={props.rankedApps.length > 0}>
              <div class="grid grid-cols-2 gap-2">
                <For each={props.rankedApps} keyed={(app) => app.link}>
                  {(app) => (
                    <a
                      href={app().link}
                      onClick={() => props.onBankTap(app().label)}
                      class={
                        app().hero
                          ? "col-span-2 flex min-h-12 items-center gap-3 rounded-cloth border border-line bg-canvas px-3 py-2 text-left text-base font-semibold text-ink"
                          : "flex min-h-12 items-center gap-2 rounded-cloth border border-line bg-canvas px-2 py-2 text-left text-base font-semibold text-ink"
                      }
                    >
                      <BankBadge app={app()} />
                      <span class="min-w-0 flex-1 truncate">
                        <span class="block truncate">{app().label}</span>
                        <Show when={app().hero}>
                          <span class="block text-base font-medium text-ink-muted">
                            Хамгийн түгээмэл
                          </span>
                        </Show>
                      </span>
                      <span class="text-ink-muted">›</span>
                    </a>
                  )}
                </For>
              </div>
            </Show>

            <div
              ref={props.qrRef}
              class="flex items-center gap-3 rounded-cloth border border-line bg-canvas p-3"
            >
              <div class="h-28 w-28 shrink-0 overflow-hidden rounded-cloth border border-line bg-surface p-1.5">
                <img
                  src={formatQrSrc(invoice().qrImage)}
                  alt={`QPay QR #${props.orderNumber}`}
                  width={112}
                  height={112}
                  class="h-full w-full object-contain"
                />
              </div>
              <div class="min-w-0 flex-1 space-y-2">
                <div class="text-base font-semibold text-ink">QPay QR код</div>
                <p class="text-base leading-snug text-ink-muted">
                  Зургийг хадгалаад банкны аппын «QR уншуулах → зургаас» хэсгээр төлж болно.
                </p>
                <ButtonLink
                  tone="ink"
                  href={formatQrSrc(invoice().qrImage)}
                  download={`qpay-${props.orderNumber}.png`}
                >
                  QR хадгалах
                </ButtonLink>
              </div>
            </div>
          </div>
        )}
      </Show>
    </Patch>
  );
}
