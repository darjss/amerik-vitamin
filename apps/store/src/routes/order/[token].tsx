import type { OrderStatus, ResolvedOrderTracking } from "@amerik/contracts";
import { useParams } from "@solidjs/router";
import { createMemo, Errored, For, Loading, Show } from "solid-js";

import { LazyCartDrawer } from "../../components/CatalogFrameView";
import { Footer } from "../../components/Footer";
import { Header } from "../../components/Header";
import { recover } from "../../components/Crash";
import { LinkProblem, LoadProblem } from "../../components/Problem";
import { SeoHead } from "../../components/SeoHead";
import { money } from "@amerik/sdk/format";

import { formatCutoffTime } from "../../lib/store-format";
import { resolveOrderTrackingAction } from "../../frames/store-actions";
import { ButtonLink } from "../../ui/Button";
import { Patch } from "../../ui/Patch";
import { SewingLoader } from "../../ui/Loader";
import { Heading } from "../../ui/Text";

type TrackedOrder = ResolvedOrderTracking["order"];

const PROGRESS: Record<OrderStatus, number> = {
  cancelled: -1,
  new: 0,
  paid: 1,
  ready_to_pack: 2,
  shipped: 3,
  delivered: 4,
};

const orderSteps = ({ status, terms, fulfillment }: TrackedOrder) => {
  const reached = (step: OrderStatus) => PROGRESS[status] >= PROGRESS[step];
  const byCourier = fulfillment === "courier";
  const packing = status === "ready_to_pack";

  return [
    { title: "Захиалсан", note: "Захиалгыг тань хүлээж авлаа", done: true, now: false },
    terms === "cod"
      ? []
      : reached("paid")
        ? { title: "Төлсөн", note: "Төлбөр орсон", done: true, now: false }
        : { title: "Төлбөр", note: "Төлбөрийг тань хүлээж байна", done: false, now: true },
    reached("shipped")
      ? { title: "Савласан", note: "Барааг тань савлаж дууссан", done: true, now: false }
      : packing
        ? { title: "Савлаж байна", note: "Барааг тань бэлтгэж байна", done: false, now: true }
        : { title: "Савлах", note: "Барааг тань бэлтгэнэ", done: false, now: false },
    byCourier
      ? reached("shipped")
        ? { title: "Хүргэлтэд гарсан", note: "Барааг тань явуулсан", done: true, now: false }
        : { title: "Хүргэлт", note: "Савласны дараа гарна", done: false, now: false }
      : [],
    reached("delivered")
      ? { title: "Хүлээж авсан", note: "Бараа таны гарт очсон", done: true, now: false }
      : { title: "Хүлээж авах", note: "Бараа таны гарт очно", done: false, now: false },
  ].flat();
};

const statusLabel = (order: TrackedOrder) =>
  order.status === "cancelled"
    ? "Цуцлагдсан"
    : order.status === "new" && order.terms === "prepay"
      ? "Төлбөр хүлээж байна"
      : (orderSteps(order).findLast((step) => step.done || step.now)?.title ?? "");

function OrderStatusView(props: { data: ResolvedOrderTracking }) {
  const order = () => props.data.order;
  const config = () => props.data.storeConfig;
  const steps = () => orderSteps(order());
  const reachedIndex = () => steps().findLastIndex((step) => step.done || step.now);

  const isUnpaid = () =>
    order().status === "new" &&
    order().balance > 0 &&
    (order().terms === "prepay" || props.data.paymentCode !== null);

  return (
    <div class="flex min-h-dvh flex-col">
      <SeoHead
        title={`Захиалга #${order().number} | Америк Витамин`}
        description={`Захиалга #${order().number} төлөв болон хүргэлтийн явц.`}
      />
      <Header />

      <main class="mx-auto w-full max-w-lg flex-1 px-4 pb-12 pt-5">
        <div class="flex items-center justify-between gap-2">
          <a href="/" class="text-base font-medium text-ink-muted">
            ← Дэлгүүр рүү буцах
          </a>
          <span class="font-bold text-accent">{statusLabel(order())}</span>
        </div>

        <Heading as="h1" class="mt-3">
          Захиалга #{order().number}
        </Heading>

        <Show when={isUnpaid()}>
          <Patch class="mt-4">
            <p class="text-base font-semibold text-ink">Төлбөр хараахан баталгаажаагүй байна</p>
            <p class="mt-1 text-base text-ink-muted tabular-nums">
              Үлдэгдэл төлбөр: <b>{money(order().balance)}</b>
            </p>
            <Show when={props.data.paymentCode}>
              {(code) => (
                <ButtonLink href={`/pay/${code()}`} class="mt-3 w-full">
                  Төлбөр төлөх · {money(order().balance)} →
                </ButtonLink>
              )}
            </Show>
          </Patch>
        </Show>

        <Patch class="mt-5">
          <Heading size="section">Захиалгын явц</Heading>

          <Show
            when={order().status !== "cancelled"}
            fallback={
              <div class="mt-3 rounded-cloth border border-danger/25 bg-danger-soft p-3.5 text-base text-danger">
                Энэ захиалга цуцлагдсан байна.
                <Show when={order().paid > 0}>
                  <span class="mt-1 block text-ink-muted">
                    Төлөгдсөн {money(order().paid)} буцаан олгогдоно.
                  </span>
                </Show>
              </div>
            }
          >
            <ol class="mt-4 space-y-0">
              <For each={steps()} keyed={(step) => step.title}>
                {(step, index) => {
                  const done = () => step().done;
                  const current = () => index() === reachedIndex();
                  const isLast = () => index() === steps().length - 1;

                  return (
                    <li class="relative grid grid-cols-[24px_minmax(0,1fr)] gap-3 pb-5 last:pb-0">
                      <Show when={!isLast()}>
                        <span
                          class={
                            index() < reachedIndex()
                              ? "absolute left-[11px] top-6 bottom-0 w-0.5 bg-accent"
                              : "absolute left-[11px] top-6 bottom-0 w-0.5 bg-line"
                          }
                        />
                      </Show>
                      <span
                        class={
                          done()
                            ? "relative z-10 flex h-6 w-6 items-center justify-center rounded-full bg-accent text-base font-bold text-surface"
                            : current()
                              ? "relative z-10 flex h-6 w-6 items-center justify-center rounded-full border-2 border-accent bg-butter text-base font-bold text-ink"
                              : "relative z-10 flex h-6 w-6 items-center justify-center rounded-full border-2 border-line bg-surface text-base text-ink-muted"
                        }
                      >
                        {done() ? "✓" : index() + 1}
                      </span>
                      <div class="pt-0.5">
                        <div
                          class={
                            current()
                              ? "text-md font-bold"
                              : done()
                                ? "text-base font-semibold text-ink"
                                : "text-base font-medium text-ink-muted"
                          }
                        >
                          {step().title}
                        </div>
                        <div class="text-base text-ink-muted">{step().note}</div>
                      </div>
                    </li>
                  );
                }}
              </For>
            </ol>
          </Show>
        </Patch>

        <Patch class="mt-4">
          <Heading size="section">Захиалсан бүтээгдэхүүн</Heading>

          <ul class="mt-3 divide-y-2 divide-dashed divide-line text-base">
            <For each={order().lines} keyed={(line) => line.productId}>
              {(line) => (
                <li class="flex items-center justify-between gap-3 py-2">
                  <div class="min-w-0 flex-1">
                    <div class="font-medium text-ink">{line().nameMn}</div>
                    <div class="text-base text-ink-muted tabular-nums">
                      {line().quantity} × {money(line().unitPrice)}
                    </div>
                  </div>
                  <span class="shrink-0 font-semibold tabular-nums text-ink">
                    {money(line().unitPrice * line().quantity)}
                  </span>
                </li>
              )}
            </For>
          </ul>

          <div class="mt-3 space-y-2 border-t border-line pt-3 text-base tabular-nums">
            <div class="flex justify-between text-ink-muted">
              <span>Хүргэлт</span>
              <span>{money(order().deliveryFee)}</span>
            </div>
            <div class="flex justify-between text-md font-bold">
              <span>Нийт дүн</span>
              <span>{money(order().total)}</span>
            </div>
            <div class="flex justify-between text-accent">
              <span>Төлсөн</span>
              <span class="font-semibold">{money(order().paid)}</span>
            </div>
            <Show when={order().balance > 0}>
              <div class="flex justify-between text-accent">
                <span>Үлдэгдэл</span>
                <span class="font-semibold">{money(order().balance)}</span>
              </div>
            </Show>
          </div>
        </Patch>

        <Patch pad="snug" class="mt-4">
          Өдөр бүр {formatCutoffTime(config())} хүртэл баталгаажсан захиалгууд тухайн өдөртөө
          хүргэлтэнд гарна.
        </Patch>
      </main>

      <Footer config={config()} />
      <LazyCartDrawer />
    </div>
  );
}

export default function OrderTrackingPage() {
  const params = useParams();

  const resolved = createMemo(() => resolveOrderTrackingAction(params.token ?? ""));

  const tracked = () => {
    const current = resolved();

    return current.ok ? current : undefined;
  };

  const failure = () => {
    const current = resolved();

    return current.ok ? undefined : current.failure;
  };

  return (
    <Errored fallback={(_error, retry) => <LoadProblem retry={() => recover(retry)} />}>
      <Loading fallback={<SewingLoader />}>
        <Show when={tracked()}>{(ok) => <OrderStatusView data={ok().data} />}</Show>
        <Show when={failure()}>{(failed) => <LinkProblem failure={failed()} />}</Show>
      </Loading>
    </Errored>
  );
}
