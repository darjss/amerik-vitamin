import type { QPayInvoiceView, ResolvedPaymentLink } from "@amerik/contracts";
import { useParams } from "@solidjs/router";
import { createEffect, createMemo, createSignal, Errored, Loading, Show } from "solid-js";

import { LazyCartDrawer } from "../../components/CatalogFrameView";
import { Footer } from "../../components/Footer";
import { Header } from "../../components/Header";
import { PaidOrder } from "../../components/PaidOrder";
import { PayUnpaid } from "../../components/PayUnpaid";
import { recover } from "../../components/Crash";
import { LinkProblem, LoadProblem } from "../../components/Problem";
import { SeoHead } from "../../components/SeoHead";
import { money } from "@amerik/sdk/format";

import { isOrderPaid } from "../../lib/store-format";
import { loadPayPageAction, resolvePaymentLinkAction } from "../../frames/store-actions";
import { useCart } from "../../lib/cart";
import type { StoreFailure } from "../../lib/store-failure";
import { takeOrderedLines } from "../../lib/unpaid-orders";
import { ButtonLink } from "../../ui/Button";
import { Patch } from "../../ui/Patch";
import { SewingLoader } from "../../ui/Loader";
import { Heading } from "../../ui/Text";

const FAST_POLL_MS = 2000;

const FAST_POLL_FOR_MS = 60_000;

const SLOW_POLL_MS = 8000;

const CHECK_LIMIT_MS = 8000;

function PayView(props: {
  code: string;
  initialData: ResolvedPaymentLink;
  beforeCutoff: boolean;
  initialExpired: boolean;
  initialQpayInvoice: QPayInvoiceView | undefined;
  initialQpayFailure: StoreFailure | undefined;
  onClosed: (failure: StoreFailure) => void;
}) {
  const [polledData, setPolledData] = createSignal<ResolvedPaymentLink>();
  const [polledExpired, setPolledExpired] = createSignal<boolean>();

  const [pollRestart, setPollRestart] = createSignal(0);
  const [unpaidAsOf, setUnpaidAsOf] = createSignal(0);
  let latestAnswer = 0;
  const cart = useCart();

  const data = () => polledData() ?? props.initialData;
  const order = () => data().order;
  const config = () => data().storeConfig;
  const expired = () => polledExpired() ?? props.initialExpired;
  const settled = () => isOrderPaid(order());
  const cancelled = () => order().status === "cancelled";
  const payable = createMemo(() => !settled() && !cancelled() && !expired());
  const trackingHref = () => `/order/${data().trackingToken}`;

  createEffect(settled, (paid) => {
    const _removed = paid ? cart.removeOrdered(takeOrderedLines(props.code)) : undefined;
  });

  const showExpired = (paid: number) => {
    const current = data();

    setPolledData({
      ...current,
      order: { ...current.order, paid, balance: current.order.total - paid },
    });
    setPolledExpired(true);
  };

  const closeLink = (failure: StoreFailure, paid: number | undefined) =>
    paid === 0 || (paid !== undefined && paid >= order().total)
      ? showExpired(paid)
      : props.onClosed(failure);

  const askForPayment = async (code: string) => {
    const startedAt = performance.now();

    const result = await resolvePaymentLinkAction(code).then(
      (answer) => answer,
      () => undefined,
    );

    const _updated =
      result?.ok && (startedAt >= latestAnswer || isOrderPaid(result.data.order))
        ? ((latestAnswer = startedAt),
          setPolledData(result.data),
          setPolledExpired(result.expired),
          setUnpaidAsOf(startedAt))
        : undefined;

    const _closed =
      result?.ok === false && result.notFound && startedAt >= latestAnswer
        ? ((latestAnswer = startedAt), closeLink(result.failure, result.paidBeforeExpiry))
        : undefined;
  };

  const checkNow = () => {
    setPollRestart((value) => value + 1);
    void askForPayment(props.code);
  };

  createEffect(
    () => ({ code: props.code, shouldPoll: payable(), restart: pollRestart() }),
    ({ code, shouldPoll }) => {
      let askedAt = -CHECK_LIMIT_MS;
      let fastUntil = 0;
      let nextCheck: ReturnType<typeof setTimeout> | undefined;

      const checkPayment = () => {
        const now = performance.now();
        const skip = document.hidden || now - askedAt < CHECK_LIMIT_MS;

        const finish = () => {
          askedAt = askedAt === now ? -CHECK_LIMIT_MS : askedAt;
        };

        return skip ? undefined : ((askedAt = now), void askForPayment(code).then(finish));
      };

      const scheduleCheck = () => {
        nextCheck = setTimeout(
          () => {
            checkPayment();
            scheduleCheck();
          },
          performance.now() < fastUntil ? FAST_POLL_MS : SLOW_POLL_MS,
        );
      };

      const startFastChecks = () => {
        fastUntil = performance.now() + FAST_POLL_FOR_MS;
        scheduleCheck();
      };

      const onVisibilityChange = () => {
        clearTimeout(nextCheck);

        return document.hidden
          ? undefined
          : ((askedAt = -CHECK_LIMIT_MS), checkPayment(), startFastChecks());
      };

      const watch = () => {
        document.addEventListener("visibilitychange", onVisibilityChange);
        window.addEventListener("focus", checkPayment);

        return document.hidden ? undefined : startFastChecks();
      };

      const _watching = shouldPoll ? watch() : undefined;

      return () => {
        clearTimeout(nextCheck);
        document.removeEventListener("visibilitychange", onVisibilityChange);
        window.removeEventListener("focus", checkPayment);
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
            <PaidOrder
              link={data()}
              beforeCutoff={props.beforeCutoff}
              trackingHref={trackingHref()}
            />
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
              initialQpayFailure={props.initialQpayFailure}
              unpaidAsOf={unpaidAsOf()}
              onCheck={checkNow}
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

  const [closed, setClosed] = createSignal<StoreFailure>();

  const okResult = () => {
    const current = resolved();

    return current.ok && !closed() ? current : undefined;
  };

  const failure = () => {
    const current = resolved();

    return current.ok ? closed() : current.failure;
  };

  return (
    <Errored fallback={(_error, retry) => <LoadProblem retry={() => recover(retry)} />}>
      <Loading fallback={<SewingLoader />}>
        <Show when={okResult()}>
          {(ok) => (
            <PayView
              code={params.code ?? ""}
              initialData={ok().data}
              beforeCutoff={ok().beforeCutoff}
              initialExpired={ok().expired}
              initialQpayInvoice={ok().qpayInvoice}
              initialQpayFailure={ok().qpayFailure}
              onClosed={setClosed}
            />
          )}
        </Show>
        <Show when={failure()}>{(failed) => <LinkProblem failure={failed()} />}</Show>
      </Loading>
    </Errored>
  );
}
