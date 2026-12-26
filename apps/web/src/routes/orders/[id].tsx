import { newId, OrderId, PaymentId } from "@amerik/contracts";
import type { EditOrder, ManualPayment, OrderDetail } from "@amerik/contracts";
import { useParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { createMemo, createSignal, For, refresh, Show, useContext } from "solid-js";
import ReturnIcon from "~icons/ph/arrow-u-up-left-bold";
import CheckIcon from "~icons/ph/check-bold";
import CheckCircleIcon from "~icons/ph/check-circle-fill";
import CopyIcon from "~icons/ph/copy-bold";
import LinkIcon from "~icons/ph/link-bold";
import WalkIcon from "~icons/ph/person-simple-walk-bold";
import PhoneIcon from "~icons/ph/phone-fill";
import WarningIcon from "~icons/ph/warning-circle-fill";

import { clock, dayTitle, money, phone, runEffect } from "@amerik/sdk";
import type { Failure } from "@amerik/sdk";
import { buttonClasses, cx } from "@amerik/ui";

import { NavBar } from "../../components/Bars";
import { Tile } from "../../components/Photos";
import { useIsOwner } from "../../components/Shell";
import { DetailSkeleton } from "../../components/Skeletons";
import { createCopied, Dock, Drawer, Failed, Loaded, Pill, Section } from "../../components/Ui";
import {
  CancelSheet,
  EditSheet,
  HeldSteps,
  nextStep,
  MoneySheet,
  payment,
  refundDue,
  StepButton,
  Stepper,
} from "../../features/orders/OrdersView";
import { ItemsSheet } from "../../features/orders/ItemsSheet";
import { preloadWith, Reads } from "../../lib/reads";
import { methodText, sourceText, statusText } from "../../lib/words";
import { createApiWrite } from "../../lib/writes";

export const route = {
  preload: preloadWith((reads, { params }) => reads.order.preload(params.id)),
};

type MoneySheetKind = "pay" | "refund";

type SheetKind = "menu" | MoneySheetKind | "edit" | "items" | "cancel";

type HeldPayment = { orderId: OrderId; paymentId: PaymentId };

const shownStatus = (order: OrderDetail) =>
  order.status === "new" && order.terms === "cod" ? "paid" : order.status;

const editable = (order: OrderDetail) =>
  !order.tuUnanswered &&
  (order.status === "new" || order.status === "paid" || order.status === "ready_to_pack");

const owing = (order: OrderDetail) => order.balance > 0 && order.status !== "cancelled";

export default function OrderPage() {
  const params = useParams();
  const isOwner = useIsOwner();
  const orderId = () => Schema.decodeUnknownSync(OrderId)(params.id);

  const reads = useContext(Reads);
  const order = reads.order.createRead(() => [params.id]);
  const now = createMemo(() => runEffect(DateTime.nowAsDate));
  const { failure, forgetFailure } = useContext(HeldSteps);
  const [sheet, setSheet] = createSignal<SheetKind>();

  const [heldPayments, setHeldPayments] = createSignal<
    Partial<Record<MoneySheetKind, HeldPayment>>
  >({});

  const [payLink, setPayLink] = createSignal<string>();
  const { send, busy, failed, setFailed } = createApiWrite({ source: order });
  const locked = () => busy() || reads.order.isOld(order());
  const { copied: linkCopied, copy: copyLink } = createCopied();

  const open = (next: SheetKind | undefined) => {
    setFailed(undefined);
    setSheet(next);
  };

  const close = () => open(undefined);

  const openMoney = (kind: MoneySheetKind) => {
    const held = heldPayments()[kind];
    const current = order();

    const retryable =
      held?.orderId === current.id && current.payments.every(({ id }) => id !== held.paymentId);

    const next = retryable
      ? held
      : { orderId: current.id, paymentId: Effect.runSync(newId(PaymentId)) };

    setHeldPayments((all) => ({ ...all, [kind]: next }));
    open(kind);
  };

  const saveMoney = (kind: MoneySheetKind, amount: number, method: ManualPayment["method"]) => {
    const held = heldPayments()[kind];

    return held === undefined
      ? undefined
      : send((api) => api.recordPayment({ ...held, amount, method }), close);
  };

  const reload = async () => {
    await refresh(order);
  };

  const edit = (change: Omit<EditOrder, "orderId">) =>
    send((api) => api.editOrder({ ...change, orderId: orderId() }), close);

  const reopen = () =>
    send(
      (api) =>
        api.reopenOrder({ orderId: orderId() }).pipe(
          Effect.as(undefined),
          Effect.catchTag("ProductUnavailable", ({ productId }) => Effect.succeed(productId)),
        ),
      (soldOut) => {
        const line = order().lines.find(({ productId }) => productId === soldOut);

        return soldOut === undefined
          ? undefined
          : setFailed({
              text: `${line?.name ?? "Бараа"} хүрэлцэхгүй байгаа тул сэргээж чадсангүй.`,
              action: "none",
            });
      },
    );

  const makePaymentLink = () => {
    send(
      (api) => api.createPaymentLink({ orderId: orderId() }),
      (link) => {
        const url = `${window.location.origin}/pay/${link.code}`;
        setPayLink(url);
        void copyLink(url);
      },
    );
  };

  return (
    <div class="lg:max-w-[760px]">
      <Loaded skeleton={<DetailSkeleton />} class="pb-28">
        <NavBar
          back="/orders"
          backLabel="Захиалга"
          title={`#${order().number}`}
          onMore={() => open("menu")}
        />

        <div class="space-y-4">
          <div class="flex flex-wrap items-center gap-2">
            <Pill tone="neutral">{statusText[shownStatus(order())]}</Pill>
            <Show when={payment(order())}>
              {(paid) => <Pill tone={paid().tone}>{paid().text}</Pill>}
            </Show>
            <span class="num ml-auto text-[13px] whitespace-nowrap text-ink-3">
              {sourceText[order().source]} · {dayTitle(order().createdAt, now())}{" "}
              {clock.format(order().createdAt)}
            </span>
          </div>

          <Show when={order().status !== "cancelled"}>
            <div class="card">
              <Stepper order={order()} />
            </div>
          </Show>

          <Show when={order().tuUnanswered}>
            <TuUnanswered
              number={order().number}
              busy={locked()}
              failed={failed()}
              onArrived={() =>
                send(
                  (api) => api.markShipped({ orderId: orderId() }),
                  () => forgetFailure(orderId()),
                )
              }
              onMissing={() =>
                send(
                  (api) => api.releaseTuDispatch({ orderId: orderId() }),
                  () => forgetFailure(orderId()),
                )
              }
            />
          </Show>

          <Show when={refundDue(order())}>
            {(due) => (
              <section class="card pad" aria-label="Мөнгө буцаах">
                <h2 class="h-sec num text-bad">{money(due())} буцааж өгөх</h2>
                <Show when={isOwner()}>
                  <div class="mt-3 flex gap-2.5">
                    <button
                      type="button"
                      disabled={locked()}
                      onClick={() => openMoney("refund")}
                      class={buttonClasses({
                        variant: order().reopenable ? undefined : "primary",
                        wide: true,
                      })}
                    >
                      Буцаасан
                    </button>
                    <Show when={order().reopenable}>
                      <button
                        type="button"
                        disabled={locked()}
                        onClick={reopen}
                        class={buttonClasses({ variant: "primary", wide: true })}
                      >
                        Захиалга сэргээх
                      </button>
                    </Show>
                  </div>
                  <Show when={order().reopenable && sheet() === undefined}>
                    <Failed failure={failed()} start />
                  </Show>
                </Show>
              </section>
            )}
          </Show>

          <Customer order={order()} onEdit={() => open("edit")} />
          <Lines order={order()} onEdit={() => open("items")} />
          <Payment
            order={order()}
            now={now()}
            busy={locked()}
            failed={failed()}
            payLink={payLink()}
            linkCopied={linkCopied()}
            onPay={() => openMoney("pay")}
            onCreateLink={makePaymentLink}
            onCopyLink={(url) => void copyLink(url)}
          />
        </div>

        <Show
          when={
            !order().tuUnanswered &&
            (nextStep(order()) !== undefined || failure(order().id) !== undefined)
          }
        >
          <Dock>
            <Failed failure={failure(order().id)} />
            <StepButton order={order()} locked={locked()} reload={reload} wide />
          </Dock>
        </Show>

        <Drawer open={sheet() === "menu"} title={`#${order().number}`} onClose={close}>
          <div class="grid gap-2.5">
            <button
              type="button"
              disabled={!editable(order())}
              onClick={() => open("edit")}
              class={buttonClasses({ wide: true })}
            >
              Утас, хаяг, тэмдэглэл засах
            </button>
            <button
              type="button"
              disabled={!editable(order())}
              onClick={() => open("items")}
              class={buttonClasses({ wide: true })}
            >
              Бараа өөрчлөх
            </button>
            <Show when={isOwner() && order().paid > 0}>
              <button
                type="button"
                onClick={() => openMoney("refund")}
                class={buttonClasses({ wide: true })}
              >
                Мөнгө буцаасан
              </button>
            </Show>
            <Show when={nextStep(order())?.step === "send_tu" && !order().tuUnanswered}>
              <button
                type="button"
                disabled={locked()}
                onClick={() =>
                  send((api) => api.handoffToCourier({ orderIds: [orderId()] }), close)
                }
                class={buttonClasses({ wide: true })}
              >
                <WalkIcon class="size-4" />
                Өөрсдөө аваачиж өгөх
              </button>
            </Show>
            <Failed failure={failed()} />
            <Show when={isOwner() && editable(order())}>
              <button
                type="button"
                onClick={() => open("cancel")}
                class={cx(buttonClasses({ wide: true }), "bg-bad-soft text-bad")}
              >
                Захиалга цуцлах
              </button>
            </Show>
          </div>
        </Drawer>

        <MoneySheet
          open={sheet() === "pay"}
          title="Мөнгө авсан"
          label="бүртгэх"
          amount={order().balance}
          method="cash"
          busy={locked()}
          failed={failed()}
          onClose={close}
          onSave={(amount, method) => saveMoney("pay", amount, method)}
        />

        <MoneySheet
          open={sheet() === "refund"}
          title="Мөнгө буцаасан"
          label="буцаасан"
          amount={refundDue(order()) || order().paid}
          max={order().paid}
          method="transfer"
          busy={locked()}
          failed={failed()}
          onClose={close}
          onSave={(amount, method) => saveMoney("refund", -amount, method)}
        />

        <ItemsSheet
          open={sheet() === "items"}
          order={order()}
          busy={locked()}
          failed={failed()}
          onClose={close}
          onSave={(lines) => edit({ lines })}
        />

        <EditSheet
          open={sheet() === "edit"}
          order={order()}
          busy={locked()}
          failed={failed()}
          onClose={close}
          onSave={edit}
        />

        <CancelSheet
          open={sheet() === "cancel"}
          busy={locked()}
          failed={failed()}
          onClose={close}
          onCancel={() => send((api) => api.cancelOrder({ orderId: orderId() }), close)}
        />
      </Loaded>
    </div>
  );
}

function TuUnanswered(props: {
  number: number;
  busy: boolean;
  failed: Failure | undefined;
  onArrived: () => void;
  onMissing: () => void;
}) {
  return (
    <section class="card pad" aria-label="TU хариу өгөөгүй">
      <h2 class="h-sec">TU хариу өгөөгүй</h2>
      <p class="mt-1 text-[14px] text-ink-2">
        TU-ийн системээс <b class="num">AU-{props.number}</b> захиалгыг хайна уу. Орсон уу?
      </p>
      <div class="mt-3 grid grid-cols-2 gap-2.5">
        <button
          type="button"
          disabled={props.busy}
          onClick={() => props.onArrived()}
          class={buttonClasses({ variant: "primary", wide: true })}
        >
          Орсон
        </button>
        <button
          type="button"
          disabled={props.busy}
          onClick={() => props.onMissing()}
          class={buttonClasses({ wide: true })}
        >
          Ороогүй
        </button>
      </div>
      <Failed failure={props.failed} />
    </section>
  );
}

function Customer(props: { order: OrderDetail; onEdit: () => void }) {
  const { copied, copy } = createCopied();

  return (
    <Section title="Захиалагч">
      <div class="card divide overflow-hidden">
        <Show when={props.order.customerPhone}>
          {(digits) => (
            <div class="flex items-center gap-3 px-4 py-3">
              <div class="min-w-0 flex-1">
                <button
                  type="button"
                  disabled={!editable(props.order)}
                  onClick={() => props.onEdit()}
                  class="num block text-[19px] font-bold tracking-tight disabled:cursor-default"
                >
                  {phone(digits())}
                </button>
                <Show
                  when={props.order.customerOrders > 1}
                  fallback={<span class="text-[13px] text-ink-3">Анхны захиалга</span>}
                >
                  <a
                    href={`/orders?view=all&q=${digits()}`}
                    class="text-[13px] text-ink-2 underline underline-offset-4"
                  >
                    Нийт {props.order.customerOrders} захиалга
                  </a>
                </Show>
              </div>
              <a href={`tel:${digits()}`} aria-label="Залгах" class="btn btn-icon call">
                <PhoneIcon class="size-5" />
              </a>
            </div>
          )}
        </Show>
        <div class="flex items-center gap-3 px-4 py-3">
          <button
            type="button"
            disabled={!editable(props.order)}
            onClick={() => props.onEdit()}
            class="min-w-0 flex-1 text-left text-[15px] disabled:cursor-default"
          >
            {props.order.address ?? "Хаяггүй"}
          </button>
          <Show when={props.order.address}>
            {(address) => (
              <button
                type="button"
                aria-label="Хаяг хуулах"
                onClick={() => void copy(address())}
                class={cx(
                  "btn btn-icon btn-round btn-sm btn-ghost",
                  copied() === "copied" && "text-ok",
                )}
              >
                <Show when={copied() === "copied"} fallback={<CopyIcon class="size-4" />}>
                  <CheckIcon class="size-4" />
                </Show>
              </button>
            )}
          </Show>
        </div>
        <Show when={props.order.notes}>
          {(notes) => (
            <button
              type="button"
              disabled={!editable(props.order)}
              onClick={() => props.onEdit()}
              class="flex w-full items-start gap-2 bg-hi-soft px-4 py-3 text-left text-[14px] font-semibold text-hi-text"
            >
              <WarningIcon class="mt-0.5 size-4 flex-none" />
              <span>{notes()}</span>
            </button>
          )}
        </Show>
      </div>
    </Section>
  );
}

function Lines(props: { order: OrderDetail; onEdit: () => void }) {
  const pieceCount = () =>
    [...props.order.lines, ...props.order.unlinkedLines].reduce(
      (total, line) => total + line.quantity,
      0,
    );

  return (
    <Section title="Бараа" note={`${pieceCount()} ш`}>
      <div class="card divide overflow-hidden">
        <For each={props.order.lines} keyed={(line) => line.productId}>
          {(line) => (
            <LineRow line={line()}>
              <Tile product={line()} size={48} still framed />
            </LineRow>
          )}
        </For>
        <For each={props.order.unlinkedLines}>
          {(line) => <LineRow line={line} note=" · хуучин дэлгүүрийн нэр" />}
        </For>
        <div class="flex items-center gap-3 px-4 py-3">
          <div class="flex-1">
            <b class="block font-semibold">Нийт</b>
            <Show when={props.order.deliveryFee > 0}>
              <span class="num block text-[13px] text-ink-3">
                Хүргэлт {money(props.order.deliveryFee)} орсон
              </span>
            </Show>
          </div>
          <b class="num text-[20px] font-bold">{money(props.order.total)}</b>
        </div>
      </div>
      <Show when={editable(props.order)}>
        <button
          type="button"
          onClick={() => props.onEdit()}
          class={cx(buttonClasses({ wide: true }), "mt-2.5")}
        >
          Бараа өөрчлөх
        </button>
      </Show>
    </Section>
  );
}

function LineRow(props: {
  line: { name: string; quantity: number; unitPrice: number };
  note?: string;
  children?: JSX.Element;
}) {
  return (
    <div class="flex items-center gap-3 px-4 py-3">
      {props.children}
      <div class="min-w-0 flex-1">
        <b class="clamp-2 block text-[15px] font-semibold">{props.line.name}</b>
        <span class="num block text-[13px] text-ink-3">
          {props.line.quantity} × {money(props.line.unitPrice)}
          {props.note}
        </span>
      </div>
      <b class="num text-[15px] font-bold whitespace-nowrap">
        {money(props.line.unitPrice * props.line.quantity)}
      </b>
    </div>
  );
}

function Payment(props: {
  order: OrderDetail;
  now: Date;
  busy: boolean;
  failed: Failure | undefined;
  payLink: string | undefined;
  linkCopied: "copied" | "failed" | undefined;
  onPay: () => void;
  onCreateLink: () => void;
  onCopyLink: (url: string) => void;
}) {
  return (
    <Show when={props.order.payments.length > 0 || owing(props.order)}>
      <Section title="Төлбөр">
        <div class="card divide overflow-hidden">
          <For each={props.order.payments} keyed={(paid) => paid.id}>
            {(paid) => (
              <div
                class={cx(
                  "flex items-center gap-3 px-4 py-3",
                  paid().amount < 0 ? "text-ink" : "text-ok",
                )}
              >
                <Show
                  when={paid().amount > 0}
                  fallback={<ReturnIcon class="size-5 flex-none text-ink-3" />}
                >
                  <CheckCircleIcon class="size-5 flex-none" />
                </Show>
                <div class="min-w-0 flex-1">
                  <b class="block font-semibold">
                    {paid().amount < 0 && "Буцаасан · "}
                    {methodText[paid().method]}
                  </b>
                  <span class="num block text-[13px] text-ink-3">
                    {dayTitle(paid().createdAt, props.now)} {clock.format(paid().createdAt)}
                  </span>
                </div>
                <b class="num font-bold">{money(paid().amount)}</b>
              </div>
            )}
          </For>
          <Show when={owing(props.order)}>
            <div class="flex items-center gap-3 px-4 py-3 font-semibold text-bad">
              <span class="flex-1">
                {props.order.terms === "cod" ? "Дараа төлнө" : "Төлбөр хүлээж"}
              </span>
              <b class="num font-bold">{money(props.order.balance)}</b>
            </div>
          </Show>
        </div>

        <Show when={owing(props.order)}>
          <div class="mt-2.5 space-y-2">
            <Failed failure={props.failed} />
            <div class="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={props.busy}
                onClick={() => props.onPay()}
                class={cx(buttonClasses(), "flex-1")}
              >
                Мөнгө бүртгэх
              </button>
              <button
                type="button"
                disabled={props.busy}
                onClick={() => props.onCreateLink()}
                class={cx(buttonClasses({ variant: "outline" }), "flex-1")}
              >
                <LinkIcon class="size-4" />
                Төлбөрийн линк
              </button>
            </div>
            <Show when={props.payLink}>
              {(url) => (
                <div class="card flex items-center gap-2 px-3 py-2 text-[13px]">
                  <span class="min-w-0 flex-1 truncate font-mono text-ink-2">{url()}</span>
                  <button
                    type="button"
                    class="btn btn-quiet btn-sm"
                    onClick={() => props.onCopyLink(url())}
                  >
                    {props.linkCopied === "copied" ? "Хуулсан" : "Хуулах"}
                  </button>
                </div>
              )}
            </Show>
          </div>
        </Show>
      </Section>
    </Show>
  );
}
