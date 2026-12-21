import type { OrderStatus, ResolvedPaymentLink } from "@amerik/contracts";
import { useParams } from "@solidjs/router";
import { createMemo, Errored, For, Loading, Show } from "solid-js";

import { CartDrawer } from "../../components/CartDrawer";
import { Footer } from "../../components/Footer";
import { Header } from "../../components/Header";
import { CatalogSkeleton, Problem } from "../../components/Problem";
import { SeoHead } from "../../components/SeoHead";
import { money } from "@amerik/sdk/format";

import { formatCutoffTime } from "../../lib/store-format";
import { resolvePaymentLinkAction } from "../../frames/store-actions";

const TIMELINE_STEPS = [
  { key: "new", title: "Шинэ", note: "Захиалга бүртгэгдсэн" },
  { key: "paid", title: "Төлөгдсөн", note: "Төлбөр баталгаажсан" },
  { key: "ready_to_pack", title: "Савласан", note: "Барааг бэлтгэж савласан" },
  { key: "shipped", title: "Хүргэлтэд", note: "Жолоочид хүлээлгэн өгсөн" },
  { key: "delivered", title: "Хүргэгдсэн", note: "Захиалга амжилттай хүргэгдсэн" },
] as const;

const STATUS_INDEX: Record<OrderStatus, number> = {
  new: 0,
  paid: 1,
  ready_to_pack: 2,
  shipped: 3,
  delivered: 4,
  cancelled: -1,
};

const STATUS_LABEL: Record<OrderStatus, string> = {
  new: "Төлбөр хүлээж байна",
  paid: "Төлөгдсөн",
  ready_to_pack: "Савлагаанд",
  shipped: "Хүргэлтэд гарсан",
  delivered: "Хүргэгдсэн",
  cancelled: "Цуцлагдсан",
};

function OrderStatusView(props: {
  token: string;
  data: ResolvedPaymentLink;
  beforeCutoff: boolean;
}) {
  const order = () => props.data.order;
  const config = () => props.data.storeConfig;
  const stepIndex = () => STATUS_INDEX[order().status];
  const isUnpaid = () => order().status === "new" && order().balance > 0;

  return (
    <div class="flex min-h-dvh flex-col bg-canvas">
      <SeoHead
        title={`Захиалга #${order().number} — Amerik Vitamin`}
        description={`Захиалга #${order().number} төлөв болон хүргэлтийн явц.`}
      />
      <Header config={config()} beforeCutoff={props.beforeCutoff} />

      <main class="mx-auto w-full max-w-lg flex-1 px-4 pb-12 pt-5 sm:px-6 sm:pt-7">
        <div class="flex items-center justify-between gap-2">
          <a href="/" class="text-[13px] font-medium text-ink-muted no-underline hover:text-ink">
            ← Дэлгүүр рүү буцах
          </a>
          <span
            class={
              order().status === "cancelled"
                ? "inline-flex items-center gap-1.5 rounded-full border border-danger/25 bg-danger-soft px-2.5 py-1 text-[12px] font-semibold text-danger"
                : isUnpaid()
                  ? "inline-flex items-center gap-1.5 rounded-full border border-warn/30 bg-warn-soft px-2.5 py-1 text-[12px] font-semibold text-warn"
                  : "inline-flex items-center gap-1.5 rounded-full border border-accent/25 bg-accent-soft px-2.5 py-1 text-[12px] font-semibold text-accent"
            }
          >
            <span class="h-1.5 w-1.5 rounded-full bg-current" />
            {STATUS_LABEL[order().status]}
          </span>
        </div>

        <h1 class="mt-3 text-[24px] font-bold tracking-tight text-ink">
          Захиалга #{order().number}
        </h1>

        <Show when={isUnpaid()}>
          <div class="mt-4 rounded-2xl border border-warn/30 bg-warn-soft p-4">
            <p class="text-[13.5px] font-semibold text-ink">Төлбөр хараахан баталгаажаагүй байна</p>
            <p class="mt-1 text-[13px] text-ink-muted tabular-nums">
              Үлдэгдэл төлбөр: <b>{money(order().balance)}</b>
            </p>
            <a
              href={`/pay/${props.token}`}
              class="mt-3 flex h-11 w-full items-center justify-center rounded-xl bg-ink px-4 text-[14px] font-semibold text-surface no-underline"
            >
              Төлбөр төлөх · {money(order().balance)} →
            </a>
          </div>
        </Show>

        <section class="mt-5 rounded-2xl border border-line bg-surface p-5">
          <h2 class="text-[13px] font-bold uppercase tracking-wide text-ink-muted">
            Захиалгын явц
          </h2>

          <Show
            when={order().status !== "cancelled"}
            fallback={
              <div class="mt-3 rounded-xl border border-danger/25 bg-danger-soft p-3.5 text-[13.5px] text-danger">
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
              <For each={TIMELINE_STEPS} keyed={(step) => step.key}>
                {(step, index) => {
                  const done = () => index() <= stepIndex();
                  const current = () => index() === stepIndex();
                  const isLast = () => index() === TIMELINE_STEPS.length - 1;

                  return (
                    <li class="relative grid grid-cols-[24px_minmax(0,1fr)] gap-3 pb-5 last:pb-0">
                      <Show when={!isLast()}>
                        <span
                          class={
                            index() < stepIndex()
                              ? "absolute left-[11px] top-6 bottom-0 w-0.5 bg-accent"
                              : "absolute left-[11px] top-6 bottom-0 w-0.5 bg-line"
                          }
                        />
                      </Show>
                      <span
                        class={
                          done()
                            ? "relative z-10 flex h-6 w-6 items-center justify-center rounded-full bg-accent text-[11px] font-bold text-surface"
                            : "relative z-10 flex h-6 w-6 items-center justify-center rounded-full border-2 border-line bg-surface text-[11px] text-ink-muted"
                        }
                      >
                        {done() ? "✓" : index() + 1}
                      </span>
                      <div class="pt-0.5">
                        <div
                          class={
                            current()
                              ? "text-[14px] font-bold text-ink"
                              : done()
                                ? "text-[14px] font-semibold text-ink"
                                : "text-[14px] font-medium text-ink-muted"
                          }
                        >
                          {step().title}
                        </div>
                        <div class="text-[12px] text-ink-muted">{step().note}</div>
                      </div>
                    </li>
                  );
                }}
              </For>
            </ol>
          </Show>
        </section>

        <section class="mt-4 rounded-2xl border border-line bg-surface p-5">
          <h2 class="text-[13px] font-bold uppercase tracking-wide text-ink-muted">
            Захиалсан бүтээгдэхүүн
          </h2>

          <ul class="mt-3 divide-y divide-line text-[13.5px]">
            <For each={order().lines} keyed={(line) => line.productId}>
              {(line) => (
                <li class="flex items-center justify-between gap-3 py-2.5">
                  <div class="min-w-0 flex-1">
                    <div class="font-medium text-ink">{line().nameMn}</div>
                    <div class="text-[12px] text-ink-muted tabular-nums">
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

          <div class="mt-3 space-y-1.5 border-t border-line pt-3 text-[13.5px] tabular-nums">
            <div class="flex justify-between text-ink-muted">
              <span>Хүргэлт</span>
              <span>{money(order().deliveryFee)}</span>
            </div>
            <div class="flex justify-between text-[15px] font-bold text-ink">
              <span>Нийт дүн</span>
              <span>{money(order().total)}</span>
            </div>
            <div class="flex justify-between text-accent">
              <span>Төлсөн</span>
              <span class="font-semibold">{money(order().paid)}</span>
            </div>
            <Show when={order().balance > 0}>
              <div class="flex justify-between text-warn">
                <span>Үлдэгдэл</span>
                <span class="font-semibold">{money(order().balance)}</span>
              </div>
            </Show>
          </div>
        </section>

        <div class="mt-4 rounded-2xl border border-line bg-surface px-4 py-3 text-[12.5px] text-ink-muted">
          Өдөр бүр {formatCutoffTime(config())} хүртэл баталгаажсан захиалгууд тухайн өдөртөө
          хүргэлтэнд гарна.
        </div>
      </main>

      <Footer config={config()} />
      <CartDrawer />
    </div>
  );
}

export default function OrderTrackingPage() {
  const params = useParams();

  const resolved = createMemo(() => resolvePaymentLinkAction(params.token ?? ""));

  return (
    <Errored fallback={() => <Problem message="Захиалгын мэдээлэл олдсонгүй." />}>
      <Loading fallback={<CatalogSkeleton />}>
        <Show
          when={resolved().ok}
          fallback={
            <Problem
              message={
                resolved().ok ? undefined : (resolved() as { readonly message: string }).message
              }
            />
          }
        >
          {(() => {
            const ok = resolved() as Extract<ReturnType<typeof resolved>, { readonly ok: true }>;

            return (
              <OrderStatusView
                token={params.token ?? ""}
                data={ok.data}
                beforeCutoff={ok.beforeCutoff}
              />
            );
          })()}
        </Show>
      </Loading>
    </Errored>
  );
}
