import { OrderId } from "@amerik/contracts";
import type { EditOrder, OrderDetail } from "@amerik/contracts";
import { useParams } from "@solidjs/router";
import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";
import {
  createMemo,
  createSignal,
  Errored,
  For,
  Loading,
  refresh,
  Show,
  useContext,
} from "solid-js";
import CheckIcon from "~icons/ph/check-bold";
import CheckCircleIcon from "~icons/ph/check-circle-fill";
import CopyIcon from "~icons/ph/copy-bold";
import LinkIcon from "~icons/ph/link-bold";
import WalkIcon from "~icons/ph/person-simple-walk-bold";
import PhoneIcon from "~icons/ph/phone-fill";
import WarningIcon from "~icons/ph/warning-circle-fill";

import { ApiClient, clock, createWrite, dayTitle, money, phone, runEffect } from "@amerik/sdk";
import type { Failure } from "@amerik/sdk";

import { NavBar } from "../../components/Bars";
import { Tile } from "../../components/Photos";
import { useIsOwner } from "../../components/Shell";
import { DetailSkeleton } from "../../components/Skeletons";
import { createCopied, Dock, Drawer, Failed, Pill, Problem } from "../../components/Ui";
import {
  EditSheet,
  HeldSteps,
  nextStep,
  payment,
  PaySheet,
  StepButton,
  Stepper,
} from "../../features/orders/OrdersView";
import { preloadWith, Reads } from "../../lib/reads";
import { button, cx, round } from "../../lib/styles";
import { methodText, sourceText, statusText } from "../../lib/words";

export const route = {
  preload: preloadWith((reads, { params }) => reads.order.preload(params.id)),
};

type SheetKind = "menu" | "pay" | "edit" | "cancel";

const shownStatus = (order: OrderDetail) =>
  order.status === "new" && order.terms === "cod" ? "paid" : order.status;

const editable = (order: OrderDetail) => order.status === "new" || order.status === "paid";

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
  const [payLink, setPayLink] = createSignal<string>();
  const { write, busy, failed, setFailed } = createWrite({ source: order });
  const locked = () => busy() || reads.order.isOld(order());
  const { copied: linkCopied, copy: copyLink } = createCopied();

  const open = (next: SheetKind | undefined) => {
    setFailed(undefined);
    setSheet(next);
  };

  const close = () => open(undefined);

  const reload = async () => {
    await refresh(order);
  };

  const edit = (address: string, notes: string) => {
    const current = order();
    const lines = current.lines.map(({ productId, quantity }) => ({ productId, quantity }));

    return !Arr.isArrayNonEmpty(lines)
      ? undefined
      : void write(
          ApiClient.use((api) =>
            api.editOrder({
              orderId: current.id,
              address,
              notes,
              deliveryFee: current.deliveryFee,
              lines,
            } satisfies EditOrder),
          ),
          close,
        );
  };

  const makePaymentLink = () => {
    void write(
      ApiClient.use((api) => api.createPaymentLink({ orderId: orderId() })),
      (link) => {
        const url = `${window.location.origin}/pay/${link.code}`;
        setPayLink(url);
        void copyLink(url);
      },
    );
  };

  return (
    <div class="lg:max-w-[760px]">
      <Errored fallback={(error) => <Problem error={error()} />}>
        <Loading fallback={<DetailSkeleton />}>
          <div class="enter pb-28">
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
                    void write(
                      ApiClient.use((api) => api.markShipped({ orderId: orderId() })),
                      () => forgetFailure(orderId()),
                    )
                  }
                  onMissing={() =>
                    void write(
                      ApiClient.use((api) => api.releaseTuDispatch({ orderId: orderId() })),
                      () => forgetFailure(orderId()),
                    )
                  }
                />
              </Show>

              <Customer order={order()} onEdit={() => open("edit")} />
              <Lines order={order()} />
              <Payment
                order={order()}
                now={now()}
                busy={locked()}
                failed={failed()}
                payLink={payLink()}
                linkCopied={linkCopied()}
                onPay={() => open("pay")}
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
                  class={button({ wide: true })}
                >
                  Хаяг, тэмдэглэл засах
                </button>
                <Show when={nextStep(order())?.step === "send_tu" && !order().tuUnanswered}>
                  <button
                    type="button"
                    disabled={locked()}
                    onClick={() =>
                      void write(
                        ApiClient.use((api) => api.handoffToCourier({ orderIds: [orderId()] })),
                        close,
                      )
                    }
                    class={button({ wide: true })}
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
                    class={cx(button({ wide: true }), "bg-bad-soft text-bad")}
                  >
                    Захиалга цуцлах
                  </button>
                </Show>
              </div>
            </Drawer>

            <PaySheet
              open={sheet() === "pay"}
              balance={order().balance}
              busy={locked()}
              failed={failed()}
              onClose={close}
              onSave={(amount, method) =>
                void write(
                  ApiClient.use((api) => api.recordPayment({ orderId: orderId(), amount, method })),
                  close,
                )
              }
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
              onCancel={() =>
                void write(
                  ApiClient.use((api) => api.cancelOrder({ orderId: orderId() })),
                  close,
                )
              }
            />
          </div>
        </Loading>
      </Errored>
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
          class={button({ tone: "primary", wide: true })}
        >
          Орсон
        </button>
        <button
          type="button"
          disabled={props.busy}
          onClick={() => props.onMissing()}
          class={button({ wide: true })}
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
    <section>
      <h2 class="label mb-1.5 px-1">Захиалагч</h2>
      <div class="card divide overflow-hidden">
        <Show when={props.order.customerPhone}>
          {(digits) => (
            <div class="flex items-center gap-3 px-4 py-3">
              <div class="min-w-0 flex-1">
                <div class="num text-[19px] font-bold tracking-tight">{phone(digits())}</div>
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
              <a href={`tel:${digits()}`} aria-label="Залгах" class={round({ tone: "butter" })}>
                <PhoneIcon class="size-4" />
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
                class={cx(round({ tone: "ghost" }), copied() === "copied" && "text-ok")}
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
    </section>
  );
}

function Lines(props: { order: OrderDetail }) {
  const pieceCount = () =>
    [...props.order.lines, ...props.order.unlinkedLines].reduce(
      (total, line) => total + line.quantity,
      0,
    );

  return (
    <section>
      <h2 class="label mb-1.5 flex items-baseline px-1">
        <span>Бараа</span>
        <span class="num ml-auto">{pieceCount()} ш</span>
      </h2>
      <div class="card divide overflow-hidden">
        <For each={props.order.lines} keyed={(line) => line.productId}>
          {(line) => (
            <div class="flex items-center gap-3 px-4 py-3">
              <Tile product={line()} size={48} still framed />
              <div class="min-w-0 flex-1">
                <b class="clamp-2 block text-[15px] font-semibold">{line().name}</b>
                <span class="num block text-[13px] text-ink-3">
                  {line().quantity} × {money(line().unitPrice)}
                </span>
              </div>
              <b class="num text-[15px] font-bold whitespace-nowrap">
                {money(line().unitPrice * line().quantity)}
              </b>
            </div>
          )}
        </For>
        <For each={props.order.unlinkedLines}>
          {(line) => (
            <div class="flex items-center gap-3 px-4 py-3">
              <div class="min-w-0 flex-1">
                <b class="clamp-2 block text-[15px] font-semibold">{line.name}</b>
                <span class="num block text-[13px] text-ink-3">
                  {line.quantity} × {money(line.unitPrice)} · хуучин дэлгүүрийн нэр
                </span>
              </div>
              <b class="num text-[15px] font-bold whitespace-nowrap">
                {money(line.unitPrice * line.quantity)}
              </b>
            </div>
          )}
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
    </section>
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
      <section>
        <h2 class="label mb-1.5 px-1">Төлбөр</h2>
        <div class="card divide overflow-hidden">
          <For each={props.order.payments} keyed={(paid) => paid.id}>
            {(paid) => (
              <div class="flex items-center gap-3 px-4 py-3">
                <CheckCircleIcon class="size-5 flex-none text-ok" />
                <div class="min-w-0 flex-1">
                  <b class="block font-semibold text-ok">{methodText[paid().method]}</b>
                  <span class="num block text-[13px] text-ink-3">
                    {dayTitle(paid().createdAt, props.now)} {clock.format(paid().createdAt)}
                  </span>
                </div>
                <b class="num font-bold text-ok">{money(paid().amount)}</b>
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
                class={cx(button({ tone: "plain" }), "flex-1")}
              >
                Мөнгө бүртгэх
              </button>
              <button
                type="button"
                disabled={props.busy}
                onClick={() => props.onCreateLink()}
                class={cx(button({ tone: "line" }), "flex-1")}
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
      </section>
    </Show>
  );
}

function CancelSheet(props: {
  open: boolean;
  busy: boolean;
  failed: Failure | undefined;
  onClose: () => void;
  onCancel: () => void;
}) {
  return (
    <Drawer open={props.open} title="Захиалга цуцлах уу?" onClose={props.onClose}>
      <p class="pb-4 text-[14px] text-ink-2">
        Цуцалсан захиалгыг буцааж сэргээх боломжгүй. Төлсөн мөнгийг өөрөө буцааж өгнө.
      </p>
      <Failed failure={props.failed} />
      <div class="flex gap-2.5">
        <button type="button" onClick={() => props.onClose()} class={button({ wide: true })}>
          Үгүй
        </button>
        <button
          type="button"
          disabled={props.busy}
          onClick={() => props.onCancel()}
          class={button({ tone: "bad", wide: true })}
        >
          Цуцлах
        </button>
      </div>
    </Drawer>
  );
}
