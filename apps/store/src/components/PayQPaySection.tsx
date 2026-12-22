import type { QPayInvoiceView } from "@amerik/contracts";
import { createSignal, For, Show } from "solid-js";

import type { RankedBankApp } from "../lib/mongolia";

function BankBadge(props: { app: RankedBankApp }) {
  const [broken, setBroken] = createSignal(false);

  return (
    <Show
      when={!broken() && props.app.logo}
      fallback={
        <span
          class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[9.5px] font-bold text-surface"
          style={{ "background-color": props.app.color }}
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
          class="h-7 w-7 shrink-0 rounded-lg border border-line/60 bg-surface object-cover"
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
  onCopyAll: () => void;
  onScrollToQr: () => void;
  qrRef: (el: HTMLDivElement) => void;
}) {
  const openingBank = () => (props.handoff.status === "opening" ? props.handoff.bank : undefined);
  const openedBank = () => (props.handoff.status === "opened" ? props.handoff.bank : undefined);
  const failedBank = () => (props.handoff.status === "failed" ? props.handoff.bank : undefined);

  return (
    <section class="space-y-3 rounded-2xl border border-line bg-surface p-4">
      <div class="flex items-center justify-between gap-2">
        <h2 class="text-[13px] font-bold uppercase tracking-wide text-ink">
          2 · QPay банкны апп &amp; QR
        </h2>
        <Show when={props.qpayBusy}>
          <span class="text-[12px] text-ink-muted">Ачаалж байна...</span>
        </Show>
      </div>

      <Show when={openingBank()}>
        {(bank) => (
          <div class="rounded-xl border border-line bg-canvas px-3.5 py-2.5 text-[13px] text-ink">
            <b>{bank()}</b> апп нээж байна...
          </div>
        )}
      </Show>

      <Show when={openedBank()}>
        {(bank) => (
          <div class="rounded-xl border border-accent/30 bg-accent-soft px-3.5 py-2.5 text-[13px] text-ink">
            <b>{bank()}</b> апп нээгдлээ. Төлсний дараа буцаж ормогц энэ хуудас автоматаар
            шинэчлэгдэнэ.
          </div>
        )}
      </Show>

      <Show when={failedBank()}>
        {(bank) => (
          <div
            role="alert"
            class="space-y-2.5 rounded-xl border border-warn/35 bg-warn-soft p-3.5 text-[13px] text-ink"
          >
            <div class="font-bold">{bank()} апп нээгдсэнгүй</div>
            <p class="text-[12.5px] text-ink-muted">
              Facebook доторх браузер банкны линк хаах тохиолдол бий. Дээрх Хаан банкны дансаар
              шилжүүлэх эсвэл доорх QR кодыг хадгалан уншуулна уу.
            </p>
            <div class="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={props.onCopyAll}
                class="h-9 flex-1 rounded-lg bg-ink px-3 text-[12.5px] font-semibold text-surface"
              >
                Данс, дүн хуулах
              </button>
              <button
                type="button"
                onClick={props.onScrollToQr}
                class="h-9 flex-1 rounded-lg border border-line bg-surface px-3 text-[12.5px] font-semibold text-ink"
              >
                QR код харах
              </button>
            </div>
          </div>
        )}
      </Show>

      <Show when={props.qpayError}>
        {(message) => (
          <div class="space-y-2.5 rounded-xl border border-warn/30 bg-warn-soft/70 p-3.5">
            <p class="text-[13px] text-warn">{message()}</p>
            <button
              type="button"
              disabled={props.qpayBusy}
              onClick={props.onRetry}
              class="h-9 rounded-lg border border-line bg-surface px-3.5 text-[12.5px] font-semibold text-ink disabled:opacity-50"
            >
              {props.qpayBusy ? "Уншиж байна..." : "QPay дахин ачаалах"}
            </button>
          </div>
        )}
      </Show>

      <Show
        when={props.qpayInvoice}
        fallback={
          <Show when={!props.qpayError}>
            <div class="space-y-2">
              <div class="h-12 animate-pulse rounded-xl bg-canvas" />
              <div class="grid grid-cols-2 gap-2">
                <div class="h-12 animate-pulse rounded-xl bg-canvas" />
                <div class="h-12 animate-pulse rounded-xl bg-canvas" />
              </div>
            </div>
          </Show>
        }
      >
        {(invoice) => (
          <div class="space-y-3.5">
            <Show when={props.rankedApps.length > 0}>
              <div class="grid grid-cols-2 gap-2">
                <For each={props.rankedApps} keyed={(app) => app.link}>
                  {(app) => (
                    <a
                      href={app().link}
                      onClick={() => props.onBankTap(app().label)}
                      class={
                        app().hero
                          ? "col-span-2 flex min-h-12 items-center gap-3 rounded-xl border border-accent/40 bg-canvas px-3 py-2 text-left text-[13.5px] font-semibold text-ink no-underline transition hover:border-accent"
                          : "flex min-h-12 items-center gap-2 rounded-xl border border-line bg-canvas px-2.5 py-2 text-left text-[12.5px] font-semibold text-ink no-underline transition hover:border-ink/30"
                      }
                    >
                      <BankBadge app={app()} />
                      <span class="min-w-0 flex-1 truncate">
                        <span class="block truncate">{app().label}</span>
                        <Show when={app().hero}>
                          <span class="block text-[11px] font-normal text-ink-muted">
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
              class="flex items-center gap-3.5 rounded-xl border border-line bg-canvas p-3"
            >
              <div class="h-28 w-28 shrink-0 overflow-hidden rounded-lg border border-line bg-surface p-1.5">
                <img
                  src={formatQrSrc(invoice().qrImage)}
                  alt={`QPay QR #${props.orderNumber}`}
                  width={112}
                  height={112}
                  class="h-full w-full object-contain"
                />
              </div>
              <div class="min-w-0 flex-1 space-y-2">
                <div class="text-[13px] font-semibold text-ink">QPay QR код</div>
                <p class="text-[12px] leading-snug text-ink-muted">
                  Зургийг хадгалаад банкны аппын «QR уншуулах → зургаас» хэсгээр төлж болно.
                </p>
                <a
                  href={formatQrSrc(invoice().qrImage)}
                  download={`qpay-${props.orderNumber}.png`}
                  class="inline-flex h-9 items-center justify-center rounded-lg border border-line bg-surface px-3 text-[12px] font-semibold text-ink no-underline"
                >
                  QR хадгалах
                </a>
              </div>
            </div>
          </div>
        )}
      </Show>
    </section>
  );
}
