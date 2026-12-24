import type { QPayInvoiceView, ResolvedPaymentLink } from "@amerik/contracts";
import { useParams } from "@solidjs/router";
import { createEffect, createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";

import { Art } from "../../components/Art";
import { LazyCartDrawer } from "../../components/CatalogFrameView";
import { Footer } from "../../components/Footer";
import { Header } from "../../components/Header";
import { PayUnpaid } from "../../components/PayUnpaid";
import { Problem } from "../../components/Problem";
import { SeoHead } from "../../components/SeoHead";
import { money } from "@amerik/sdk/format";

import { formatCutoffTime, isOrderPaid } from "../../lib/store-format";
import { loadPayPageAction, resolvePaymentLinkAction } from "../../frames/store-actions";
import { useCart } from "../../lib/cart";
import { takeOrderedLines } from "../../lib/unpaid-orders";
import { ButtonLink } from "../../ui/Button";
import { Patch } from "../../ui/Patch";
import { SewingLoader } from "../../ui/Loader";
import { Heading } from "../../ui/Text";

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

  const [pollStopped, setPollStopped] = createSignal(false);
  const [pollRestart, setPollRestart] = createSignal(0);
  const [checkingNow, setCheckingNow] = createSignal(false);
  const cart = useCart();

  const data = () => polledData() ?? props.initialData;
  const order = () => data().order;
  const config = () => data().storeConfig;
  const expired = () => polledExpired() ?? props.initialExpired;
  const settled = () => isOrderPaid(order());
  const cancelled = () => order().status === "cancelled";
  const payable = () => !settled() && !cancelled() && !expired();
  const trackingHref = () => `/order/${data().trackingToken}`;

  createEffect(settled, (paid) => {
    const _removed = paid ? cart.removeOrdered(takeOrderedLines(props.code)) : undefined;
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

        const _rv = shouldPoll
          ? document.removeEventListener("visibilitychange", onVisibilityChange)
          : undefined;

        const _rf = shouldPoll ? window.removeEventListener("focus", onFocus) : undefined;
      };
    },
  );

  return (
    <div class="flex min-h-dvh flex-col">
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
              <Patch>
                <Art
                  name="cheer"
                  width={240}
                  height={228}
                  class="mx-auto mb-4 w-36 animate-nod"
                  eager
                />
                <div class="text-center">
                  <div class="min-w-0">
                    <Heading as="h1">Төлбөр баталгаажлаа</Heading>
                    <p class="mt-1 text-base text-ink-muted tabular-nums">
                      Захиалга #{order().number} ·{" "}
                      {money(order().paid > 0 ? order().paid : order().total)}
                    </p>
                  </div>
                </div>

                <p class="mt-4 text-center text-md">
                  {order().fulfillment === "pickup"
                    ? "Таны захиалга савлагаанд орлоо. Ирж авах хаяг, цагийг бид утсаар эсвэл Facebook хуудсаар тохирно."
                    : props.beforeCutoff
                      ? `Таны захиалга савлагаанд орлоо. ${formatCutoffTime(config())} хүртэл баталгаажсан тул өнөөдөр хүргэлтэнд гарна.`
                      : `Таны захиалга савлагаанд орлоо. Маргааш хүргэлтэнд гарна.`}
                </p>

                <ButtonLink href={trackingHref()} class="mt-5 w-full">
                  Захиалгаа хянах
                </ButtonLink>
              </Patch>

              <Patch>
                <Heading size="section">Захиалгын бүтээгдэхүүн</Heading>
                <ul class="mt-2 divide-y-2 divide-dashed divide-line text-base">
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
                <div class="mt-2 space-y-1 border-t border-line pt-2 text-base tabular-nums">
                  <div class="flex justify-between text-ink-muted">
                    <span>{order().fulfillment === "pickup" ? "Ирж авах" : "Хүргэлт"}</span>
                    <span>{money(order().deliveryFee)}</span>
                  </div>
                  <div class="flex justify-between font-bold text-ink">
                    <span>Нийт төлсөн</span>
                    <span>{money(order().paid > 0 ? order().paid : order().total)}</span>
                  </div>
                </div>
              </Patch>
            </section>
          }
        >
          <Show
            when={!cancelled() && !expired()}
            fallback={
              <Patch pad="roomy">
                <Heading as="h1">
                  {cancelled()
                    ? `Захиалга #${order().number} цуцлагдсан`
                    : "Төлбөрийн хугацаа дууссан"}
                </Heading>
                <p class="mt-2 text-base text-ink-muted">
                  {cancelled()
                    ? order().paid > 0
                      ? `Энэ захиалгад ${money(order().paid)} төлбөр бүртгэгдсэн тул буцаан олголт хийгдэнэ.`
                      : "Энэ захиалга цуцлагдсан байна. Шинээр захиалах боломжтой."
                    : "Энэ төлбөрийн холбоосын хугацаа дууссан байна. Дахин захиална уу."}
                </p>
                <ButtonLink tone="ink" href="/" class="mt-5">
                  Бараа харах
                </ButtonLink>
              </Patch>
            }
          >
            <PayUnpaid
              code={props.code}
              data={data()}
              initialQpayInvoice={props.initialQpayInvoice}
              initialQpayError={props.initialQpayError}
              pollStopped={pollStopped()}
              checkingNow={checkingNow()}
              onCheck={handleManualCheck}
            />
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
      <Loading fallback={<SewingLoader />}>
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
