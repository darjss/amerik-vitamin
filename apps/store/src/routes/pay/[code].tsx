import type { QPayInvoiceView, ResolvedPaymentLink } from "@amerik/contracts";
import { useParams } from "@solidjs/router";
import {
  action,
  createEffect,
  createMemo,
  createOptimistic,
  createSignal,
  Errored,
  For,
  Loading,
  Show,
} from "solid-js";

import { CartDrawer } from "../../components/CartDrawer";
import { Footer } from "../../components/Footer";
import { Header } from "../../components/Header";
import { type HandoffState, PayQPaySection } from "../../components/PayQPaySection";
import { CatalogSkeleton, Problem } from "../../components/Problem";
import { SeoHead } from "../../components/SeoHead";
import { money } from "@amerik/sdk/format";

import { formatCutoffTime } from "../../lib/store-format";
import {
  createQPayForLinkAction,
  loadPayPageAction,
  resolvePaymentLinkAction,
} from "../../frames/store-actions";
import { copyTextWithFallback } from "../../lib/clipboard";
import { rankQPayApps } from "../../lib/mongolia";

const isOrderSettled = (order: ResolvedPaymentLink["order"]) =>
  order.status !== "cancelled" && (order.status !== "new" || order.balance <= 0);

const POLL_INTERVAL_MS = 2000;

const POLL_MAX_ACTIVE_MS = 60_000;

function PayView(props: {
  code: string;
  initialData: ResolvedPaymentLink;
  beforeCutoff: boolean;
  initialExpired: boolean;
  initialQpayInvoice: QPayInvoiceView | undefined;
  initialQpayError: string | undefined;
}) {
  const [polledData, setPolledData] = createSignal<ResolvedPaymentLink>();
  const [polledExpired, setPolledExpired] = createSignal<boolean>();
  const [copiedField, setCopiedField] = createSignal<string>();
  const [copyMessage, setCopyMessage] = createSignal("");

  const [qpayInvoice, setQpayInvoice] = createSignal<QPayInvoiceView | undefined>(
    props.initialQpayInvoice,
  );

  const [qpayError, setQpayError] = createSignal<string | undefined>(props.initialQpayError);
  const [qpayBusy, setQpayBusy] = createOptimistic(false);
  const [pollStopped, setPollStopped] = createSignal(false);
  const [pollRestart, setPollRestart] = createSignal(0);
  const [checkingNow, setCheckingNow] = createSignal(false);
  const [handoff, setHandoff] = createSignal<HandoffState>({ status: "idle" });

  let copyResetTimer: ReturnType<typeof setTimeout> | undefined;
  let handoffTimer: ReturnType<typeof setTimeout> | undefined;
  let khanSectionRef: HTMLElement | undefined;
  let qrSectionRef: HTMLElement | undefined;

  const data = () => polledData() ?? props.initialData;
  const order = () => data().order;
  const config = () => data().storeConfig;
  const expired = () => polledExpired() ?? props.initialExpired;
  const settled = () => isOrderSettled(order());
  const cancelled = () => order().status === "cancelled";
  const payable = () => !settled() && !cancelled() && !expired();
  const dueAmount = () => Math.max(0, order().balance);
  const trackingHref = () => `/order/${data().trackingToken}`;

  const accountDisplay = () => config().khanAccountFull ?? config().khanAccount;
  const accountCopyValue = () => accountDisplay().replaceAll(/\s+/gu, "");
  const accountName = () => config().khanAccountName ?? "Amerik Vitamin";
  const paymentRef = () => String(order().number);

  const paidPct = () =>
    order().total > 0 ? Math.min(100, Math.round((order().paid / order().total) * 100)) : 0;

  const rankedApps = () => {
    const invoice = qpayInvoice();

    return invoice ? rankQPayApps(invoice.urls) : [];
  };

  const loadQPay = action(async function* fetchQPay(code: string) {
    setQpayBusy(true);
    setQpayError(undefined);
    const result = await createQPayForLinkAction(code);
    yield;

    const _handled = result.ok ? setQpayInvoice(result.invoice) : setQpayError(result.message);
  });

  const handleManualCheck = () => {
    setCheckingNow(true);
    setPollStopped(false);
    setPollRestart((value) => value + 1);

    void resolvePaymentLinkAction(props.code)
      .then((result) => {
        const _updated = result.ok
          ? (setPolledData(result.data), setPolledExpired(result.expired))
          : undefined;
      })
      .finally(() => {
        setCheckingNow(false);
      });
  };

  createEffect(
    () => ({ code: props.code, shouldPoll: payable(), restart: pollRestart() }),
    ({ code, shouldPoll }) => {
      let active = true;
      let inFlight = false;
      let activeElapsedMs = 0;

      const checkPayment = () => {
        const skip = !active || !shouldPoll || inFlight || document.hidden;

        return skip
          ? undefined
          : ((inFlight = true),
            void resolvePaymentLinkAction(code)
              .then((result) => {
                const _updated =
                  active && result.ok
                    ? (setPolledData(result.data), setPolledExpired(result.expired))
                    : undefined;
              })
              .finally(() => {
                inFlight = false;
              }));
      };

      const stopTimer = () => {
        const _ci = intervalId !== undefined ? clearInterval(intervalId) : undefined;
        intervalId = undefined;
      };

      const onTick = () => {
        activeElapsedMs = document.hidden ? activeElapsedMs : activeElapsedMs + POLL_INTERVAL_MS;
        const exhausted = activeElapsedMs >= POLL_MAX_ACTIVE_MS;

        return exhausted ? (stopTimer(), setPollStopped(true)) : checkPayment();
      };

      let intervalId: ReturnType<typeof setInterval> | undefined = shouldPoll
        ? (setPollStopped(false), setInterval(onTick, POLL_INTERVAL_MS))
        : undefined;

      const onVisibilityChange = () => {
        const _handoffUpdate =
          document.hidden && handoff().status === "opening"
            ? setHandoff((prev) =>
                prev.status === "opening" ? { status: "opened", bank: prev.bank } : prev,
              )
            : undefined;

        return document.hidden
          ? undefined
          : ((activeElapsedMs = 0),
            setPollStopped(false),
            intervalId === undefined && shouldPoll
              ? (intervalId = setInterval(onTick, POLL_INTERVAL_MS))
              : undefined,
            checkPayment());
      };

      const onFocus = () => checkPayment();

      const _v = shouldPoll
        ? document.addEventListener("visibilitychange", onVisibilityChange)
        : undefined;

      const _f = shouldPoll ? window.addEventListener("focus", onFocus) : undefined;

      return () => {
        active = false;
        stopTimer();
        const _ct = copyResetTimer !== undefined ? clearTimeout(copyResetTimer) : undefined;
        const _ht = handoffTimer !== undefined ? clearTimeout(handoffTimer) : undefined;

        const _rv = shouldPoll
          ? document.removeEventListener("visibilitychange", onVisibilityChange)
          : undefined;

        const _rf = shouldPoll ? window.removeEventListener("focus", onFocus) : undefined;
      };
    },
  );

  const handleCopy = async (field: string, value: string) => {
    const method = await copyTextWithFallback(value);

    const _clearPrev = copyResetTimer !== undefined ? clearTimeout(copyResetTimer) : undefined;
    setCopiedField(method === "manual" ? undefined : field);

    setCopyMessage(
      method === "manual"
        ? "Хуулж чадсангүй. Дээрх утгыг удаан дарж хуулна уу."
        : "Хуулагдлаа. Банкны аппаа нээгээд буулгана уу.",
    );

    copyResetTimer = setTimeout(() => {
      setCopiedField(undefined);
    }, 1800);
  };

  const handleCopyAll = async () => {
    const summaryText = [
      "Хаан банк",
      `Данс: ${accountCopyValue()}`,
      `Хүлээн авагч: ${accountName()}`,
      `Дүн: ${dueAmount()}`,
      `Гүйлгээний утга: ${paymentRef()}`,
    ].join("\n");

    await handleCopy("all", summaryText);
    khanSectionRef?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const handleBankTap = (bankLabel: string) => {
    const _clearPrev = handoffTimer !== undefined ? clearTimeout(handoffTimer) : undefined;
    setHandoff({ status: "opening", bank: bankLabel });

    handoffTimer = setTimeout(() => {
      setHandoff((prev) =>
        prev.status === "opening" && !document.hidden
          ? { status: "failed", bank: prev.bank }
          : prev,
      );
    }, 1500);
  };

  return (
    <div class="flex min-h-dvh flex-col bg-canvas">
      <SeoHead
        title={`Захиалга #${order().number} төлбөр — Amerik Vitamin`}
        description={`Захиалга #${order().number} төлбөрийн мэдээлэл.`}
      />
      <Header config={config()} beforeCutoff={props.beforeCutoff} />

      <main class="mx-auto w-full max-w-lg flex-1 px-4 pb-12 pt-5 sm:px-6 sm:pt-7">
        <Show
          when={!settled()}
          fallback={
            <section class="space-y-4">
              <div class="rounded-3xl border border-accent/30 bg-accent-soft p-5">
                <div class="flex items-start gap-3.5">
                  <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-[18px] font-bold text-surface">
                    ✓
                  </span>
                  <div class="min-w-0">
                    <h1 class="text-[20px] font-bold tracking-tight text-ink">
                      Төлбөр баталгаажлаа
                    </h1>
                    <p class="mt-1 text-[13.5px] text-ink-muted tabular-nums">
                      Захиалга #{order().number} ·{" "}
                      {money(order().paid > 0 ? order().paid : order().total)}
                    </p>
                  </div>
                </div>

                <p class="mt-4 rounded-2xl bg-surface/80 px-3.5 py-2.5 text-[13px] text-ink">
                  {order().fulfillment === "pickup"
                    ? "Таны захиалга савлагаанд орлоо. Ирж авах хаяг, цагийг бид утсаар эсвэл Facebook хуудсаар тохирно."
                    : props.beforeCutoff
                      ? `Таны захиалга савлагаанд орлоо. ${formatCutoffTime(config())} хүртэл баталгаажсан тул өнөөдөр хүргэлтэнд гарна.`
                      : `Таны захиалга савлагаанд орлоо. Маргааш хүргэлтэнд гарна.`}
                </p>

                <a
                  href={trackingHref()}
                  class="mt-4 flex h-12 w-full items-center justify-center rounded-xl bg-accent px-4 text-[14.5px] font-semibold text-surface no-underline transition hover:bg-accent-hover"
                >
                  Захиалгын явц харах →
                </a>
              </div>

              <div class="rounded-2xl border border-line bg-surface p-4">
                <h2 class="text-[12.5px] font-bold uppercase tracking-wide text-ink-muted">
                  Захиалгын бүтээгдэхүүн
                </h2>
                <ul class="mt-2.5 divide-y divide-line text-[13.5px]">
                  <For each={order().lines} keyed={(line) => line.productId}>
                    {(line) => (
                      <li class="flex items-center justify-between gap-3 py-2.5">
                        <span class="min-w-0 flex-1 text-ink">
                          {line().quantity}× {line().nameMn}
                        </span>
                        <span class="shrink-0 font-semibold tabular-nums text-ink">
                          {money(line().unitPrice * line().quantity)}
                        </span>
                      </li>
                    )}
                  </For>
                </ul>
                <div class="mt-2 space-y-1 border-t border-line pt-2.5 text-[13.5px] tabular-nums">
                  <div class="flex justify-between text-ink-muted">
                    <span>{order().fulfillment === "pickup" ? "Ирж авах" : "Хүргэлт"}</span>
                    <span>{money(order().deliveryFee)}</span>
                  </div>
                  <div class="flex justify-between font-bold text-ink">
                    <span>Нийт төлсөн</span>
                    <span>{money(order().paid > 0 ? order().paid : order().total)}</span>
                  </div>
                </div>
              </div>
            </section>
          }
        >
          <Show
            when={!cancelled() && !expired()}
            fallback={
              <section class="rounded-3xl border border-warn/30 bg-warn-soft p-6 text-center">
                <h1 class="text-[20px] font-bold tracking-tight text-ink">
                  {cancelled()
                    ? `Захиалга #${order().number} цуцлагдсан`
                    : "Төлбөрийн хугацаа дууссан"}
                </h1>
                <p class="mt-2 text-[13.5px] text-ink-muted">
                  {cancelled()
                    ? order().paid > 0
                      ? `Энэ захиалгад ${money(order().paid)} төлбөр бүртгэгдсэн тул буцаан олголт хийгдэнэ.`
                      : "Энэ захиалга цуцлагдсан байна. Шинээр захиалах боломжтой."
                    : "Энэ төлбөрийн холбоосын хугацаа дууссан байна. Каталогоос шинээр захиална уу."}
                </p>
                <a
                  href="/"
                  class="mt-5 inline-flex h-11 items-center justify-center rounded-full bg-ink px-6 text-[13.5px] font-semibold text-surface no-underline"
                >
                  Каталог руу буцах
                </a>
              </section>
            }
          >
            <div class="space-y-4">
              <div class="flex items-center justify-between gap-2">
                <h1 class="text-[18px] font-bold tracking-tight text-ink">Төлбөр төлөх</h1>
                <span
                  class={
                    order().paid > 0
                      ? "inline-flex items-center gap-1.5 rounded-full border border-warn/30 bg-warn-soft px-2.5 py-1 text-[12px] font-semibold text-warn"
                      : "inline-flex items-center gap-1.5 rounded-full border border-accent/25 bg-accent-soft px-2.5 py-1 text-[12px] font-semibold text-accent"
                  }
                >
                  <span class="h-1.5 w-1.5 rounded-full bg-current" />
                  {order().paid > 0 ? "Хэсэгчлэн төлсөн" : "Төлбөр хүлээж байна"}
                </span>
              </div>

              <section class="rounded-2xl border border-line bg-surface p-4">
                <div class="flex items-end justify-between gap-3">
                  <div>
                    <div class="text-[12px] text-ink-muted">
                      Захиалга #{order().number} · төлөх дүн
                    </div>
                    <div
                      data-testid="pay-due-amount"
                      class="mt-0.5 text-[28px] font-bold leading-none tracking-tight tabular-nums text-ink"
                    >
                      {money(dueAmount())}
                    </div>
                  </div>
                  <div class="text-right text-[12px] tabular-nums text-ink-muted">
                    <Show
                      when={order().paid > 0}
                      fallback={<span>Нийт {money(order().total)}</span>}
                    >
                      <div class="font-semibold text-accent">Төлсөн {money(order().paid)}</div>
                      <div>Нийт {money(order().total)}</div>
                    </Show>
                  </div>
                </div>

                <Show when={order().paid > 0}>
                  <div class="mt-3 space-y-1.5">
                    <div class="h-1.5 w-full overflow-hidden rounded-full bg-canvas">
                      <div
                        class="h-full rounded-full bg-accent transition-all"
                        style={{ width: `${paidPct()}%` }}
                      />
                    </div>
                    <p class="text-[12.5px] font-medium text-warn tabular-nums">
                      Үлдэгдэл {money(dueAmount())} шилжүүлснээр захиалга баталгаажна.
                    </p>
                  </div>
                </Show>

                <details class="mt-3 border-t border-line pt-2.5 text-[13px]">
                  <summary class="flex cursor-pointer list-none items-center justify-between font-medium text-ink-muted">
                    <span>Захиалгын задаргаа ({order().lines.length} төрөл)</span>
                    <span>▾</span>
                  </summary>
                  <ul class="mt-2 space-y-1.5">
                    <For each={order().lines} keyed={(line) => line.productId}>
                      {(line) => (
                        <li class="flex justify-between gap-2 text-ink">
                          <span class="min-w-0 flex-1">
                            {line().quantity}× {line().nameMn}
                          </span>
                          <span class="shrink-0 tabular-nums">
                            {money(line().unitPrice * line().quantity)}
                          </span>
                        </li>
                      )}
                    </For>
                    <li class="flex justify-between gap-2 border-t border-line/70 pt-1.5 text-ink-muted">
                      <span>Хүргэлт</span>
                      <span class="tabular-nums">{money(order().deliveryFee)}</span>
                    </li>
                  </ul>
                </details>
              </section>

              <section
                ref={(el) => {
                  khanSectionRef = el;
                }}
                class="space-y-2.5 rounded-2xl border border-line bg-surface p-4"
              >
                <div class="flex items-center justify-between gap-2">
                  <h2 class="text-[13px] font-bold uppercase tracking-wide text-ink">
                    1 · Хаан банк руу шилжүүлэх
                  </h2>
                  <span
                    class="inline-flex h-7 items-center rounded-lg px-2 text-[10.5px] font-bold text-surface"
                    style={{ "background-color": "#0b8f4a" }}
                  >
                    ХААН
                  </span>
                </div>

                <div class="flex items-center justify-between gap-2 rounded-xl border border-line bg-canvas px-3 py-2">
                  <div class="min-w-0">
                    <div class="text-[11px] text-ink-muted">Дансны дугаар</div>
                    <div
                      data-testid="khan-account"
                      class="break-all font-mono text-[14.5px] font-bold text-ink"
                    >
                      {accountDisplay()}
                    </div>
                  </div>
                  <button
                    type="button"
                    data-copy="account"
                    onClick={() => void handleCopy("account", accountCopyValue())}
                    class={
                      copiedField() === "account"
                        ? "h-10 min-w-24 shrink-0 rounded-lg bg-accent px-3 text-[12.5px] font-semibold text-surface"
                        : "h-10 min-w-20 shrink-0 rounded-lg border border-line bg-surface px-3 text-[12.5px] font-semibold text-ink active:scale-[0.98]"
                    }
                  >
                    {copiedField() === "account" ? "Хуулагдлаа" : "Хуулах"}
                  </button>
                </div>

                <div class="flex items-center justify-between gap-2 rounded-xl border border-line bg-canvas px-3 py-2">
                  <div class="min-w-0">
                    <div class="text-[11px] text-ink-muted">Хүлээн авагч</div>
                    <div class="text-[14px] font-semibold text-ink">{accountName()}</div>
                  </div>
                </div>

                <div class="flex items-center justify-between gap-2 rounded-xl border border-line bg-canvas px-3 py-2">
                  <div class="min-w-0">
                    <div class="text-[11px] text-ink-muted">Яг төлөх дүн</div>
                    <div
                      data-testid="khan-amount"
                      class="font-mono text-[16px] font-bold tabular-nums text-ink"
                    >
                      {money(dueAmount())}
                    </div>
                  </div>
                  <button
                    type="button"
                    data-copy="amount"
                    onClick={() => void handleCopy("amount", String(dueAmount()))}
                    class={
                      copiedField() === "amount"
                        ? "h-10 min-w-24 shrink-0 rounded-lg bg-accent px-3 text-[12.5px] font-semibold text-surface"
                        : "h-10 min-w-20 shrink-0 rounded-lg border border-line bg-surface px-3 text-[12.5px] font-semibold text-ink active:scale-[0.98]"
                    }
                  >
                    {copiedField() === "amount" ? "Хуулагдлаа" : "Хуулах"}
                  </button>
                </div>

                <div class="flex items-center justify-between gap-2 rounded-xl border border-ink/25 bg-canvas px-3 py-2">
                  <div class="min-w-0">
                    <div class="text-[11px] text-ink-muted">Гүйлгээний утга (яг энэ дугаар)</div>
                    <div
                      data-testid="khan-ref"
                      class="font-mono text-[18px] font-bold tracking-wider text-ink"
                    >
                      {paymentRef()}
                    </div>
                  </div>
                  <button
                    type="button"
                    data-copy="ref"
                    onClick={() => void handleCopy("ref", paymentRef())}
                    class={
                      copiedField() === "ref"
                        ? "h-10 min-w-24 shrink-0 rounded-lg bg-accent px-3 text-[12.5px] font-semibold text-surface"
                        : "h-10 min-w-20 shrink-0 rounded-lg border border-line bg-surface px-3 text-[12.5px] font-semibold text-ink active:scale-[0.98]"
                    }
                  >
                    {copiedField() === "ref" ? "Хуулагдлаа" : "Хуулах"}
                  </button>
                </div>

                <button
                  type="button"
                  data-copy="all"
                  onClick={() => void handleCopyAll()}
                  class={
                    copiedField() === "all"
                      ? "flex h-11 w-full items-center justify-center rounded-xl bg-accent px-4 text-[13.5px] font-semibold text-surface"
                      : "flex h-11 w-full items-center justify-center rounded-xl bg-ink px-4 text-[13.5px] font-semibold text-surface active:scale-[0.99]"
                  }
                >
                  {copiedField() === "all" ? "Бүгдийг хууллаа ✓" : "Бүгдийг хуулах"}
                </button>

                <Show when={copyMessage().length > 0}>
                  <p role="status" aria-live="polite" class="text-[12.5px] font-medium text-accent">
                    {copyMessage()}
                  </p>
                </Show>

                <p class="text-[12px] leading-relaxed text-ink-muted">
                  Шилжүүлэг ормогц автоматаар баталгаажиж энэ хуудас өөрөө шинэчлэгдэнэ.
                </p>
              </section>

              <PayQPaySection
                orderNumber={order().number}
                qpayBusy={qpayBusy()}
                qpayError={qpayError()}
                qpayInvoice={qpayInvoice()}
                rankedApps={rankedApps()}
                handoff={handoff()}
                onRetry={() => void loadQPay(props.code)}
                onBankTap={handleBankTap}
                onCopyAll={() => void handleCopyAll()}
                onScrollToQr={() =>
                  qrSectionRef?.scrollIntoView({ behavior: "smooth", block: "nearest" })
                }
                qrRef={(el) => {
                  qrSectionRef = el;
                }}
              />

              <div class="flex items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-4 py-3 text-[12.5px] text-ink-muted">
                <Show
                  when={!pollStopped()}
                  fallback={
                    <div class="flex items-center gap-2">
                      <span>Автомат шалгалт зогслоо</span>
                      <button
                        type="button"
                        disabled={checkingNow()}
                        onClick={handleManualCheck}
                        class="h-8 rounded-lg border border-line bg-canvas px-3 text-[12px] font-semibold text-ink disabled:opacity-50"
                      >
                        {checkingNow() ? "Шалгаж байна..." : "Шалгах"}
                      </button>
                    </div>
                  }
                >
                  <span>Төлбөр шалгаж байна (2 сек тутам)</span>
                </Show>
                <a
                  href={trackingHref()}
                  class="shrink-0 font-semibold text-ink no-underline hover:underline"
                >
                  Захиалгын төлөв →
                </a>
              </div>
            </div>
          </Show>
        </Show>
      </main>

      <Footer config={config()} />
      <CartDrawer />
    </div>
  );
}

export default function PaymentPage() {
  const params = useParams();

  const resolved = createMemo(() => loadPayPageAction(params.code ?? ""));

  const okResult = () => {
    const current = resolved();

    return current.ok ? current : undefined;
  };

  const errorMessage = () => {
    const current = resolved();

    return current.ok ? undefined : current.message;
  };

  return (
    <Errored fallback={() => <Problem message="Төлбөрийн хуудас ачаалж чадсангүй." />}>
      <Loading fallback={<CatalogSkeleton />}>
        <Show when={okResult()} fallback={<Problem message={errorMessage()} />}>
          {(ok) => (
            <PayView
              code={params.code ?? ""}
              initialData={ok().data}
              beforeCutoff={ok().beforeCutoff}
              initialExpired={ok().expired}
              initialQpayInvoice={ok().qpayInvoice}
              initialQpayError={ok().qpayError}
            />
          )}
        </Show>
      </Loading>
    </Errored>
  );
}
