import type { QPayInvoiceView } from "@amerik/contracts";
import { createEffect, createSignal, For, onSettled, Show } from "solid-js";

import type { RankedBankApp } from "../lib/mongolia";
import type { FailureAction, StoreFailure } from "../lib/store-failure";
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

function BankGrid(props: {
  apps: ReadonlyArray<RankedBankApp>;
  onBankTap: (bankLabel: string) => void;
}) {
  return (
    <div class="my-3 grid grid-cols-3 gap-2">
      <For each={props.apps} keyed={(app) => app.link}>
        {(app) => (
          <a
            href={app().link}
            data-bank={app().label}
            onClick={() => props.onBankTap(app().label)}
            class="stitched flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-cloth bg-canvas px-2.5 py-2.5 text-center text-sm leading-tight font-semibold outline-ink/25 transition-transform duration-200 ease-spring active:scale-95"
          >
            <BankBadge app={app()} />
            {app().label}
          </a>
        )}
      </For>
    </div>
  );
}

function QPayNextStep(props: {
  action: FailureAction["kind"];
  transfer: boolean;
  trackingHref: string;
  onRetry: () => void;
  onUseTransfer: () => void;
}) {
  const canRetry = () => props.action === "retry" || props.action === "payByTransfer";

  return (
    <div class="flex flex-wrap gap-2">
      <Show when={canRetry() && props.transfer}>
        <Button tone="ink" class="flex-1" onClick={() => props.onUseTransfer()}>
          Дансаар төлөх
        </Button>
      </Show>
      <Show when={canRetry()}>
        <Button tone="butter" class="flex-1" onClick={() => props.onRetry()}>
          Дахин оролдох
        </Button>
      </Show>
      <Show when={props.action === "viewOrder"}>
        <ButtonLink tone="ink" class="flex-1" href={props.trackingHref}>
          Захиалгаа харах
        </ButtonLink>
      </Show>
      <Show
        when={props.action === "contact" || (props.action === "payByTransfer" && !props.transfer)}
      >
        <ButtonLink tone="ink" class="flex-1" href="/contact">
          Бидэнд бичих
        </ButtonLink>
      </Show>
    </div>
  );
}

export type HandoffState =
  | { readonly status: "idle" }
  | {
      readonly status: "opening" | "away" | "checking" | "unpaid" | "unknown" | "failed";
      readonly bank: string;
    };

const FRONT_BANKS = 4;

const formatQrSrc = (raw: string) =>
  raw.startsWith("data:") || raw.startsWith("http://") || raw.startsWith("https://")
    ? raw
    : `data:image/png;base64,${raw}`;

const FOLD =
  "flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 font-semibold [&::-webkit-details-marker]:hidden";

export function PayQPaySection(props: {
  orderNumber: number;
  lead: boolean;
  transfer: boolean;
  qpayBusy: boolean;
  qpayFailure: StoreFailure | undefined;
  trackingHref: string;
  qpayInvoice: QPayInvoiceView | undefined;
  rankedApps: ReadonlyArray<RankedBankApp>;
  handoff: HandoffState;
  onRetry: () => void;
  onBankTap: (bankLabel: string) => void;
  onCheck: (bankLabel: string) => void;
  onUseTransfer: () => void;
}) {
  let qrFold: HTMLDetailsElement | undefined;
  let notice!: HTMLDivElement;

  const bankWhen = (...statuses: ReadonlyArray<HandoffState["status"]>) =>
    props.handoff.status !== "idle" && statuses.includes(props.handoff.status)
      ? props.handoff.bank
      : undefined;

  const stuckBank = () => bankWhen("failed", "unpaid");
  const noticeBank = () => bankWhen("checking", "unpaid", "unknown", "failed");

  createEffect(
    () => noticeBank(),
    (bank) => {
      const _shown = bank ? notice.scrollIntoView({ block: "nearest" }) : undefined;
    },
  );

  const mainApp = () => props.rankedApps[0];
  const frontApps = () => props.rankedApps.slice(1, FRONT_BANKS);
  const otherApps = () => props.rankedApps.slice(FRONT_BANKS);

  const appNamed = (bank: string) =>
    props.rankedApps.find((app) => app.label === bank) ?? mainApp();

  const showQr = () => {
    const _shown = qrFold
      ? ((qrFold.open = true), qrFold.scrollIntoView({ block: "center" }))
      : undefined;
  };

  return (
    <Patch>
      <div class="flex items-center justify-between gap-2">
        <Heading size="section">Банкны аппаар төлөх</Heading>
        <Show when={props.qpayBusy}>
          <span class="text-base text-ink-muted">Ачаалж байна...</span>
        </Show>
      </div>

      <div ref={notice} role="status" class="scroll-mt-24">
        <Show when={bankWhen("opening", "away")}>
          {(bank) => (
            <p class="mt-3 rounded-cloth bg-butter-soft p-4 text-md">
              <b>{bank()}</b> апп нээж байна. Төлсний дараа энэ хуудас руу буцаж ирээрэй.
            </p>
          )}
        </Show>
        <Show when={bankWhen("checking")}>
          <div class="mt-3 rounded-cloth bg-butter-soft p-4">
            <b class="block text-lg">Төлбөрийг шалгаж байна</b>
            <p class="mt-1 text-base">Хэдхэн секунд хүлээгээрэй.</p>
            <div class="basting mt-3 h-3" />
          </div>
        </Show>
        <Show when={bankWhen("unknown")}>
          {(bank) => (
            <div class="mt-3 rounded-cloth bg-butter-soft p-4">
              <b class="block text-lg">Төлбөрийг шалгаж чадсангүй</b>
              <p class="mt-1 text-base">
                Төлсөн бол дахин төлөх хэрэггүй. Интернэтээ шалгаад дахин шалгаарай.
              </p>
              <Button class="mt-3 w-full" onClick={() => props.onCheck(bank())}>
                Дахин шалгах
              </Button>
            </div>
          )}
        </Show>
        <Show when={stuckBank()}>
          {(bank) => (
            <div class="mt-3 space-y-3 rounded-cloth bg-butter-soft p-4">
              <div>
                <b class="block text-lg">
                  {props.handoff.status === "failed"
                    ? `${bank()} апп нээгдсэнгүй`
                    : "Төлбөр хараахан орж ирээгүй байна"}
                </b>
                <p class="mt-1 text-base">
                  {props.handoff.status === "failed"
                    ? "Дахин нээж үзээрэй. Болохгүй бол QR кодоор эсвэл дансаар төлж болно."
                    : "Төлсөн бол дахин шалгаарай. Амжаагүй бол доороос үргэлжлүүлээрэй."}
                </p>
              </div>
              <Show when={appNamed(bank())}>
                {(app) => (
                  <ButtonLink
                    href={app().link}
                    class="w-full"
                    onClick={() => props.onBankTap(app().label)}
                  >
                    {app().label} дахин нээх
                  </ButtonLink>
                )}
              </Show>
              <div class="flex flex-wrap gap-2">
                <Button tone="butter" class="flex-1" onClick={() => props.onCheck(bank())}>
                  Дахин шалгах
                </Button>
                <Button tone="butter" class="flex-1" onClick={showQr}>
                  QR код
                </Button>
                <Show when={props.transfer}>
                  <Button tone="butter" class="flex-1" onClick={() => props.onUseTransfer()}>
                    Дансаар
                  </Button>
                </Show>
              </div>
            </div>
          )}
        </Show>
      </div>

      <Show when={props.qpayFailure}>
        {(failure) => (
          <div class="mt-3 space-y-3 rounded-cloth bg-butter-soft p-4">
            <p class="text-base">{failure().text}</p>
            <QPayNextStep
              action={failure().action.kind}
              transfer={props.transfer}
              trackingHref={props.trackingHref}
              onRetry={props.onRetry}
              onUseTransfer={props.onUseTransfer}
            />
          </div>
        )}
      </Show>

      <Show
        when={props.qpayInvoice}
        fallback={
          <Show when={!props.qpayFailure}>
            <div class="mt-3 space-y-2">
              <div class="basting h-16" />
              <div class="basting h-20" />
            </div>
          </Show>
        }
      >
        {(invoice) => (
          <div class="mt-3">
            <Show when={!noticeBank() && mainApp()}>
              {(app) => (
                <ButtonLink
                  tone={props.lead ? "cloth" : "butter"}
                  href={app().link}
                  class="w-full"
                  data-bank={app().label}
                  onClick={() => props.onBankTap(app().label)}
                >
                  <BankBadge app={app()} />
                  {app().label} апп нээх
                </ButtonLink>
              )}
            </Show>
            <BankGrid apps={frontApps()} onBankTap={props.onBankTap} />
            <Show when={otherApps().length > 0}>
              <details class="mt-3 border-t-2 border-dashed border-line">
                <summary class={FOLD}>
                  <span>Бусад банк ({otherApps().length})</span>
                  <span aria-hidden="true">▾</span>
                </summary>
                <BankGrid apps={otherApps()} onBankTap={props.onBankTap} />
              </details>
            </Show>

            <QrFold
              src={formatQrSrc(invoice().qrImage)}
              orderNumber={props.orderNumber}
              hold={(fold) => {
                qrFold = fold;
              }}
            />
          </div>
        )}
      </Show>
    </Patch>
  );
}

function QrFold(props: {
  src: string;
  orderNumber: number;
  hold: (fold: HTMLDetailsElement) => void;
}) {
  let fold!: HTMLDetailsElement;

  onSettled(() => {
    props.hold(fold);
    fold.open = window.matchMedia("(min-width: 760px)").matches;
  });

  return (
    <details ref={fold} class="border-t-2 border-dashed border-line">
      <summary class={FOLD}>
        <span>QR кодоор төлөх</span>
        <span aria-hidden="true">▾</span>
      </summary>
      <div class="flex items-center gap-3 pb-1">
        <div class="h-28 w-28 shrink-0 overflow-hidden rounded-cloth border border-line bg-photo p-1.5">
          <img
            src={props.src}
            alt={`QPay QR #${props.orderNumber}`}
            width={112}
            height={112}
            class="h-full w-full object-contain"
          />
        </div>
        <div class="min-w-0 flex-1 space-y-2">
          <p class="text-base leading-snug text-ink-muted">
            Зургийг хадгалаад банкны аппын «QR уншуулах → зургаас» хэсгээр төлж болно.
          </p>
          <ButtonLink tone="ink" href={props.src} download={`qpay-${props.orderNumber}.png`}>
            QR хадгалах
          </ButtonLink>
        </div>
      </div>
    </details>
  );
}
