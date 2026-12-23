import type { QPayInvoiceView, ResolvedPaymentLink } from "@amerik/contracts";
import { useLocation, useParams } from "@solidjs/router";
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

import { Art } from "../../components/Art";
import { LazyCartDrawer } from "../../components/CatalogFrameView";
import { Footer } from "../../components/Footer";
import { Header } from "../../components/Header";
import { PayMethods } from "../../components/PayMethods";
import { type HandoffState, PayQPaySection } from "../../components/PayQPaySection";
import { PayTransferSection } from "../../components/PayTransferSection";
import { CatalogSkeleton, Problem } from "../../components/Problem";
import { SeoHead } from "../../components/SeoHead";
import { money } from "@amerik/sdk/format";

import { formatCutoffTime } from "../../lib/store-format";
import {
  createQPayForLinkAction,
  loadPayPageAction,
  resolvePaymentLinkAction,
} from "../../frames/store-actions";
import type { PayMethod } from "../../lib/checkout-form";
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

  const [qpayInvoice, setQpayInvoice] = createSignal<QPayInvoiceView | undefined>(
    props.initialQpayInvoice,
  );

  const [qpayError, setQpayError] = createSignal<string | undefined>(props.initialQpayError);
  const [qpayBusy, setQpayBusy] = createOptimistic(false);
  const [pollStopped, setPollStopped] = createSignal(false);
  const [pollRestart, setPollRestart] = createSignal(0);
  const [checkingNow, setCheckingNow] = createSignal(false);
  const [handoff, setHandoff] = createSignal<HandoffState>({ status: "idle" });

  let handoffTimer: ReturnType<typeof setTimeout> | undefined;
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

  const account = () => config().khanAccountFull ?? "";
  const hasAccount = () => account().length > 0;
  const paymentRef = () => String(order().number);

  const location = useLocation();

  const [method, setMethod] = createSignal<PayMethod>(() =>
    hasAccount() && location.query.method !== "qpay" ? "transfer" : "qpay",
  );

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
        const _ht = handoffTimer !== undefined ? clearTimeout(handoffTimer) : undefined;

        const _rv = shouldPoll
          ? document.removeEventListener("visibilitychange", onVisibilityChange)
          : undefined;

        const _rf = shouldPoll ? window.removeEventListener("focus", onFocus) : undefined;
      };
    },
  );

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
      <Header bare />

      <main class="mx-auto w-full max-w-lg flex-1 px-4 pb-12 pt-5">
        <Show
          when={!settled()}
          fallback={
            <section class="space-y-4">
              <div class="patch p-5">
                <Art name="s1" width={230} height={231} class="mx-auto mb-4 w-32" eager />
                <div class="text-center">
                  <div class="min-w-0">
                    <h1 class="mid">Төлбөр баталгаажлаа</h1>
                    <p class="mt-1 text-[15px] text-ink-muted tabular-nums">
                      Захиалга #{order().number} ·{" "}
                      {money(order().paid > 0 ? order().paid : order().total)}
                    </p>
                  </div>
                </div>

                <p class="mt-4 text-center text-[17px]">
                  {order().fulfillment === "pickup"
                    ? "Таны захиалга савлагаанд орлоо. Ирж авах хаяг, цагийг бид утсаар эсвэл Facebook хуудсаар тохирно."
                    : props.beforeCutoff
                      ? `Таны захиалга савлагаанд орлоо. ${formatCutoffTime(config())} хүртэл баталгаажсан тул өнөөдөр хүргэлтэнд гарна.`
                      : `Таны захиалга савлагаанд орлоо. Маргааш хүргэлтэнд гарна.`}
                </p>

                <a href={trackingHref()} class="cloth mt-5 w-full">
                  Захиалгаа хянах
                </a>
              </div>

              <div class="patch p-4">
                <h2 class="text-[19px] font-extrabold tracking-tight">Захиалгын бүтээгдэхүүн</h2>
                <ul class="mt-2 lines text-[15px]">
                  <For each={order().lines} keyed={(line) => line.productId}>
                    {(line) => (
                      <li class="flex items-center justify-between gap-3 py-2">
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
                <div class="mt-2 space-y-1 border-t border-line pt-2 text-[15px] tabular-nums">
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
              <section class="patch p-6 text-center">
                <h1 class="mid">
                  {cancelled()
                    ? `Захиалга #${order().number} цуцлагдсан`
                    : "Төлбөрийн хугацаа дууссан"}
                </h1>
                <p class="mt-2 text-[15px] text-ink-muted">
                  {cancelled()
                    ? order().paid > 0
                      ? `Энэ захиалгад ${money(order().paid)} төлбөр бүртгэгдсэн тул буцаан олголт хийгдэнэ.`
                      : "Энэ захиалга цуцлагдсан байна. Шинээр захиалах боломжтой."
                    : "Энэ төлбөрийн холбоосын хугацаа дууссан байна. Дахин захиална уу."}
                </p>
                <a href="/" class="mt-5 inkbtn">
                  Бараа харах
                </a>
              </section>
            }
          >
            <div class="space-y-4">
              <div class="flex items-center justify-between gap-2">
                <h1 class="mid">Төлбөр төлөх</h1>
              </div>

              <section class="patch p-4">
                <div class="flex items-end justify-between gap-3">
                  <div>
                    <div class="text-[15px] text-ink-muted">
                      Захиалга #{order().number} · төлөх дүн
                    </div>
                    <div
                      data-testid="pay-due-amount"
                      class="mt-0.5 text-[36px] font-extrabold leading-none tracking-tight tabular-nums text-ink"
                    >
                      {money(dueAmount())}
                    </div>
                  </div>
                  <div class="text-right text-[15px] tabular-nums text-ink-muted">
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
                  <div class="mt-3 space-y-2">
                    <div class="h-1.5 w-full overflow-hidden rounded-full bg-canvas">
                      <div
                        class="h-full rounded-full bg-accent"
                        style={{ width: `${paidPct()}%` }}
                      />
                    </div>
                    <p class="text-[15px] font-medium text-warn tabular-nums">
                      Үлдэгдэл {money(dueAmount())} шилжүүлснээр захиалга баталгаажна.
                    </p>
                  </div>
                </Show>

                <details class="mt-3 border-t border-line pt-2 text-[15px]">
                  <summary class="flex cursor-pointer list-none items-center justify-between font-medium text-ink-muted">
                    <span>Захиалгын задаргаа ({order().lines.length} төрөл)</span>
                    <span>▾</span>
                  </summary>
                  <ul class="mt-2 space-y-2">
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
                    <li class="flex justify-between gap-2 border-t border-line/70 pt-2 text-ink-muted">
                      <span>Хүргэлт</span>
                      <span class="tabular-nums">{money(order().deliveryFee)}</span>
                    </li>
                  </ul>
                </details>
              </section>

              <PayMethods method={method()} transfer={hasAccount()} onSelect={setMethod} />

              <Show
                when={method() === "transfer"}
                fallback={
                  <PayQPaySection
                    orderNumber={order().number}
                    transfer={hasAccount()}
                    qpayBusy={qpayBusy()}
                    qpayError={qpayError()}
                    qpayInvoice={qpayInvoice()}
                    rankedApps={rankedApps()}
                    handoff={handoff()}
                    onRetry={() => void loadQPay(props.code)}
                    onBankTap={handleBankTap}
                    onUseTransfer={() => setMethod("transfer")}
                    onScrollToQr={() =>
                      qrSectionRef?.scrollIntoView({ behavior: "smooth", block: "nearest" })
                    }
                    qrRef={(el) => {
                      qrSectionRef = el;
                    }}
                  />
                }
              >
                <PayTransferSection
                  account={account()}
                  accountName={config().khanAccountName}
                  amount={dueAmount()}
                  reference={paymentRef()}
                />
              </Show>

              <div class="flex items-center justify-between gap-2 patch px-4 py-3 text-[15px] text-ink-muted">
                <Show
                  when={!pollStopped()}
                  fallback={
                    <div class="flex items-center gap-2">
                      <span>Автомат шалгалт зогслоо</span>
                      <button
                        type="button"
                        disabled={checkingNow()}
                        onClick={handleManualCheck}
                        class="h-8 rounded-lg border border-line bg-canvas px-3 text-[15px] font-semibold text-ink disabled:opacity-50"
                      >
                        {checkingNow() ? "Шалгаж байна..." : "Шалгах"}
                      </button>
                    </div>
                  }
                >
                  <span>Төлбөр орохыг шалгаж байна</span>
                </Show>
                <a href={trackingHref()} class="shrink-0 font-semibold text-ink">
                  Захиалгын төлөв →
                </a>
              </div>
            </div>
          </Show>
        </Show>
      </main>

      <Footer config={config()} bare />
      <LazyCartDrawer />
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
