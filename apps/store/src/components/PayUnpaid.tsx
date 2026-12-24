import type { QPayInvoiceView, ResolvedPaymentLink } from "@amerik/contracts";
import { money } from "@amerik/sdk/format";
import { useLocation } from "@solidjs/router";
import {
  action,
  createEffect,
  createOptimistic,
  createSignal,
  For,
  onSettled,
  Show,
  untrack,
} from "solid-js";

import { createQPayForLinkAction } from "../frames/store-actions";
import type { PayMethod } from "../lib/checkout-form";
import { rankQPayApps } from "../lib/mongolia";
import { Button } from "../ui/Button";
import { Patch } from "../ui/Patch";
import { Heading } from "../ui/Text";
import { TransferByFacebook } from "./PayMethods";
import type { HandoffState } from "./PayQPaySection";
import { PayQPaySection } from "./PayQPaySection";
import { PayTransferSection } from "./PayTransferSection";
import { PayTrust } from "./PayTrust";

const APP_OPEN_WAIT_MS = 8000;

const RETURN_CHECK_MS = 10_000;

const FRESH_ANSWER_MS = 5000;

const ANSWER_HOLDS_MS = 15_000;

const HANDOFF_KEY = "amerik.bank-app.v1";

const withSession = <A,>(use: (storage: Storage) => A) => {
  try {
    return use(window.sessionStorage);
  } catch {
    return undefined;
  }
};

const readHandoff = (code: string) => {
  const [savedCode, bank] = (withSession((storage) => storage.getItem(HANDOFF_KEY)) ?? "").split(
    "|",
  );

  return savedCode === code ? bank : undefined;
};

const saveHandoff = (code: string, bank: string) =>
  withSession((storage) => storage.setItem(HANDOFF_KEY, `${code}|${bank}`));

const clearHandoff = () => withSession((storage) => storage.removeItem(HANDOFF_KEY));

export function PayUnpaid(props: {
  code: string;
  data: ResolvedPaymentLink;
  initialQpayInvoice: QPayInvoiceView | undefined;
  initialQpayError: string | undefined;
  unpaidAsOf: number;
  pollStopped: boolean;
  checkingNow: boolean;
  onCheck: () => void;
}) {
  const [qpayInvoice, setQpayInvoice] = createSignal(untrack(() => props.initialQpayInvoice));
  const [qpayError, setQpayError] = createSignal(untrack(() => props.initialQpayError));
  const [qpayBusy, setQpayBusy] = createOptimistic(false);
  const [handoff, setHandoff] = createSignal<HandoffState>({ status: "idle" });
  const location = useLocation();

  let handoffTimer: ReturnType<typeof setTimeout> | undefined;
  let transferRef: HTMLDivElement | undefined;

  const order = () => props.data.order;
  const config = () => props.data.storeConfig;
  const dueAmount = () => Math.max(0, order().balance);
  const account = () => config().khanAccountFull ?? "";
  const hasAccount = () => account().length > 0;

  const first = (): PayMethod =>
    hasAccount() && location.query.method === "transfer" ? "transfer" : "qpay";

  const paidPct = () =>
    order().total > 0 ? Math.min(100, Math.round((order().paid / order().total) * 100)) : 0;

  const rankedApps = () => rankQPayApps(qpayInvoice()?.urls ?? []);

  const loadQPay = action(async function* fetchQPay(code: string) {
    setQpayBusy(true);
    setQpayError(undefined);
    const result = await createQPayForLinkAction(code);
    yield;

    const _handled = result.ok ? setQpayInvoice(result.invoice) : setQpayError(result.message);
  });

  const settleHandoff = (
    status: () => "failed" | "unpaid" | "unknown",
    bank: string,
    afterMs: number,
  ) => {
    clearTimeout(handoffTimer);

    handoffTimer = setTimeout(() => {
      clearHandoff();
      setHandoff({ status: status(), bank });
    }, afterMs);
  };

  const checkOutcome = () =>
    props.unpaidAsOf > performance.now() - FRESH_ANSWER_MS ? "unpaid" : "unknown";

  const turnNotice = (from: HandoffState["status"], status: "unpaid" | "unknown") =>
    setHandoff((current) =>
      current.status !== "idle" && current.status === from
        ? { status, bank: current.bank }
        : current,
    );

  createEffect(
    () => props.unpaidAsOf,
    (answeredAt) => {
      const holdsFor = answeredAt + ANSWER_HOLDS_MS - performance.now();
      const _recovered = holdsFor > 0 ? turnNotice("unknown", "unpaid") : undefined;
      const expiry = setTimeout(() => turnNotice("unpaid", "unknown"), holdsFor);

      return () => clearTimeout(expiry);
    },
  );

  const openBank = (bank: string) => {
    saveHandoff(props.code, bank);
    setHandoff({ status: "opening", bank });
    settleHandoff(() => "failed", bank, APP_OPEN_WAIT_MS);
  };

  const checkAfterReturn = (bank: string) => {
    setHandoff({ status: "checking", bank });
    settleHandoff(checkOutcome, bank, RETURN_CHECK_MS);
  };

  const checkAgain = (bank: string) => {
    checkAfterReturn(bank);
    props.onCheck();
  };

  onSettled(() => {
    const interrupted = readHandoff(props.code);
    const _resumed = interrupted === undefined ? undefined : checkAfterReturn(interrupted);

    const onVisibilityChange = () => {
      const current = handoff();

      return current.status === "idle"
        ? undefined
        : document.hidden
          ? (clearTimeout(handoffTimer), setHandoff({ status: "away", bank: current.bank }))
          : current.status === "away"
            ? checkAfterReturn(current.bank)
            : undefined;
    };

    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      clearTimeout(handoffTimer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  });

  const transfer = () => (
    <Show when={hasAccount()} fallback={<TransferByFacebook />}>
      <div ref={transferRef} class="scroll-mt-4">
        <PayTransferSection
          account={account()}
          accountName={config().khanAccountName}
          amount={dueAmount()}
          reference={String(order().number)}
          lead={first() === "transfer"}
        />
      </div>
    </Show>
  );

  return (
    <div class="space-y-4">
      <Heading as="h1">Төлбөр төлөх</Heading>

      <Patch>
        <div class="flex items-end justify-between gap-3">
          <div>
            <div class="text-base text-ink-muted">Захиалга #{order().number} · төлөх дүн</div>
            <div
              data-testid="pay-due-amount"
              class="mt-0.5 text-3xl font-black leading-none tracking-tight tabular-nums text-ink"
            >
              {money(dueAmount())}
            </div>
          </div>
          <Show when={order().paid > 0}>
            <div class="text-right text-base tabular-nums text-ink-muted">
              <div class="font-semibold text-accent">Төлсөн {money(order().paid)}</div>
              <div>Нийт {money(order().total)}</div>
            </div>
          </Show>
        </div>

        <Show when={order().paid > 0}>
          <div class="mt-3 space-y-2">
            <div class="h-1.5 w-full overflow-hidden rounded-full bg-canvas">
              <div
                class="h-full w-(--paid) rounded-full bg-accent"
                style={{ "--paid": `${paidPct()}%` }}
              />
            </div>
            <p class="text-base font-medium text-accent tabular-nums">
              Үлдэгдэл {money(dueAmount())} шилжүүлснээр захиалга баталгаажна.
            </p>
          </div>
        </Show>

        <details class="mt-3 border-t border-line pt-2 text-base">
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
            <li class="flex justify-between gap-2 border-t border-line pt-2 text-ink-muted">
              <span>Хүргэлт</span>
              <span class="tabular-nums">{money(order().deliveryFee)}</span>
            </li>
          </ul>
        </details>
      </Patch>

      <Show when={first() === "transfer"}>{transfer()}</Show>

      <PayQPaySection
        orderNumber={order().number}
        lead={first() === "qpay"}
        transfer={hasAccount()}
        qpayBusy={qpayBusy()}
        qpayError={qpayError()}
        qpayInvoice={qpayInvoice()}
        rankedApps={rankedApps()}
        handoff={handoff()}
        onRetry={() => void loadQPay(props.code)}
        onBankTap={openBank}
        onCheck={checkAgain}
        onUseTransfer={() => transferRef?.scrollIntoView({ block: "start" })}
      />

      <Show when={first() === "qpay"}>{transfer()}</Show>

      <Patch pad="snug">
        <div role="status" class="flex min-h-12 items-center justify-between gap-3">
          <Show
            when={props.pollStopped}
            fallback={
              <span>Төлбөр орохыг шалгаж байна. Орсон даруйд энэ хуудас шинэчлэгдэнэ.</span>
            }
          >
            <span>Төлсөн бол дахин шалгаарай.</span>
            <Button tone="butter" disabled={props.checkingNow} onClick={() => props.onCheck()}>
              {props.checkingNow ? "Шалгаж байна" : "Шалгах"}
            </Button>
          </Show>
        </div>
      </Patch>

      <PayTrust
        config={config()}
        pickup={order().fulfillment === "pickup"}
        trackingHref={`/order/${props.data.trackingToken}`}
      />
    </div>
  );
}
