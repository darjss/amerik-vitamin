import type { StoreConfigView } from "@amerik/contracts";
import { clock } from "@amerik/sdk/clock";
import { money } from "@amerik/sdk/format";
import { useNavigate } from "@solidjs/router";
import { isServer } from "@solidjs/web";
import {
  action,
  createEffect,
  createMemo,
  createOptimistic,
  createSignal,
  Errored,
  isHydrating,
  Loading,
  onSettled,
  Show,
} from "solid-js";

import { Art } from "../components/Art";
import { LazyCartDrawer } from "../components/CatalogFrameView";
import { CartNotices, readCachedCheckoutConfig, refreshCart } from "../components/CartLines";
import { CheckoutBag } from "../components/CheckoutBag";
import { CheckoutDelivery } from "../components/CheckoutDelivery";
import { Footer } from "../components/Footer";
import { Header } from "../components/Header";
import { PayMethods } from "../components/PayMethods";
import { recover } from "../components/Crash";
import { LoadProblem } from "../components/Problem";
import { SeoHead } from "../components/SeoHead";
import {
  getStoreConfigAction,
  isUnpaidOrderCurrentAction,
  placeStoreOrderAction,
} from "../frames/store-actions";
import { useCart } from "../lib/cart";
import type { CheckoutErrors, UpdateForm } from "../lib/checkout-form";
import {
  checkoutErrors,
  deliveryEta,
  emptyCheckoutForm,
  firstInvalidField,
  formattedAddress,
  setField,
} from "../lib/checkout-form";
import { resolveDeliveryZone } from "../lib/mongolia";
import { leavesToday } from "../lib/store-format";
import {
  currentOrderKey,
  findSameUnpaidOrder,
  forgetCheckoutDraft,
  forgetDelivery,
  forgetOrderKey,
  orderFingerprint,
  readCheckoutDraft,
  readRememberedForm,
  rememberDelivery,
  rememberUnpaidOrder,
  saveCheckoutDraft,
} from "../lib/unpaid-orders";
import { Button, ButtonLink, TextButton } from "../ui/Button";
import { Patch } from "../ui/Patch";
import { Field, Input, PhoneInput, TextArea } from "../ui/Form";
import { SewingLoader } from "../ui/Loader";
import { Heading } from "../ui/Text";

const NO_ERRORS: Partial<CheckoutErrors> = {};

const NO_REPLY = {
  ok: false as const,
  failure: { text: "Холболт тасарлаа. Дахин дарна уу, захиалга давхардахгүй." },
  changed: undefined,
};

const nullIfBlank = (value: string) => (value.trim().length > 0 ? value.trim() : null);

function CheckoutContent(props: { config: StoreConfigView; beforeCutoff: boolean }) {
  const cart = useCart();
  const navigate = useNavigate();
  const [form, replaceForm] = createSignal(emptyCheckoutForm());

  const setForm: UpdateForm = (change) => {
    replaceForm((current) => {
      const draft = { ...current };
      change(draft);

      return draft;
    });
  };

  const [showErrors, setShowErrors] = createSignal(false);
  const [submitError, setSubmitError] = createSignal<string>();
  const [busy, setBusy] = createOptimistic(false);
  const [settled, setSettled] = createSignal(false);

  const showForm = () =>
    settled() && cart.ready() ? cart.state.items.length > 0 : cart.expectedFilled;

  const [prefilled, setPrefilled] = createSignal(false);

  onSettled(() => {
    setSettled(true);
    const _checked = cart.ready() ? void cart.dropPaidOrders() : undefined;
    const unfinished = readCheckoutDraft();
    const saved = unfinished ?? readRememberedForm();

    const _restored = saved
      ? (setForm((draft) => {
          Object.assign(draft, saved, {
            method: props.config.khanAccountFull === null ? "qpay" : saved.method,
          });
        }),
        setPrefilled(unfinished === undefined))
      : undefined;

    return () => cart.clearNotices();
  });

  let untouched: string | undefined;

  createEffect(
    () => ({ ready: settled(), written: JSON.stringify(form()) }),
    ({ ready, written }) => {
      const _saved = ready
        ? untouched === undefined
          ? (untouched = written)
          : written === untouched
            ? undefined
            : ((untouched = ""), saveCheckoutDraft(written))
        : undefined;
    },
  );

  createEffect(
    () => cart.ready(),
    (ready) => {
      const _checking = ready ? void refreshCart(cart) : undefined;
    },
  );

  const startBlank = () => {
    forgetDelivery();
    forgetCheckoutDraft();
    setPrefilled(false);
    setForm((draft) => {
      Object.assign(draft, emptyCheckoutForm());
    });
  };

  const lines = () =>
    cart.state.items.map((item) => ({ productId: item.product.id, quantity: item.quantity }));

  const bag = () => JSON.stringify(lines());

  const [changed, setChanged] = createSignal<{
    bag: string;
    total: number;
    config: StoreConfigView | undefined;
  }>();

  const config = () => changed()?.config ?? props.config;

  const summary = () => {
    const change = changed();
    const totals = cart.totals(config());

    return change?.bag === bag() ? { ...totals, grandTotal: change.total } : totals;
  };

  const errors = createMemo(() => checkoutErrors(form()));
  const shownErrors = () => (showErrors() ? errors() : NO_ERRORS);

  const placeOrder = action(async function* submitCheckout() {
    setBusy(true);
    setSubmitError(undefined);
    const sent = form();
    const ordered = lines();
    const photos = cart.state.items.flatMap(({ product }) => product.image ?? []);
    const shown = { bag: bag(), total: summary().grandTotal };

    const fingerprint = await orderFingerprint(sent, ordered);
    const unpaid = findSameUnpaidOrder(fingerprint);

    const canReuse =
      unpaid !== undefined &&
      (await isUnpaidOrderCurrentAction({ code: unpaid.code, lines: ordered }).then(
        (current) => current,
        () => false,
      ));

    const placeNew = async () => {
      const placed = await placeStoreOrderAction({
        orderKey: currentOrderKey(),
        expectedTotal: shown.total,
        phone: sent.phone,
        name: nullIfBlank(sent.name),
        address: formattedAddress(sent),
        notes: nullIfBlank(sent.notes),
        deliveryZone: resolveDeliveryZone(sent.region, sent.district),
        lines: ordered,
      }).catch(() => NO_REPLY);

      return placed.ok ? { ok: true as const, code: placed.order.paymentCode } : placed;
    };

    const result = canReuse ? { ok: true as const, code: unpaid.code } : await placeNew();

    const _remembered = result.ok
      ? (rememberUnpaidOrder({
          code: result.code,
          due: shown.total,
          fingerprint,
          lines: ordered,
          photos,
        }),
        rememberDelivery(sent),
        forgetCheckoutDraft(),
        forgetOrderKey())
      : undefined;

    yield;

    const _handled = result.ok
      ? navigate(`/pay/${result.code}?method=${sent.method}`)
      : (setSubmitError(result.failure.text),
        result.changed
          ? (cart.updatePrices(result.changed.prices),
            setChanged({ ...result.changed, bag: shown.bag }))
          : void refreshCart(cart));
  });

  const handleSubmit = (event: SubmitEvent) => {
    event.preventDefault();
    setShowErrors(true);
    const invalid = firstInvalidField(errors());
    const target = invalid ? document.querySelector<HTMLElement>(`#checkout-${invalid}`) : null;

    const _focused = target
      ? (target.scrollIntoView({ block: "center" }), target.focus({ preventScroll: true }))
      : undefined;

    return invalid !== undefined || cart.state.items.length === 0 ? undefined : void placeOrder();
  };

  return (
    <div class="flex min-h-dvh flex-col">
      <SeoHead
        title="Захиалга | Америк Витамин"
        description="Захиалгын мэдээллээ бөглөөд дансаар эсвэл QPay-ээр төлнө."
        noindex
      />
      <Header bare />
      <main class="mx-auto w-full max-w-5xl flex-1 px-4 pt-4">
        <CartNotices class="mb-4" />
        <Show
          when={showForm()}
          fallback={
            <Patch pad="roomy" class="mx-auto mt-6 max-w-lg">
              <Art
                name="walker"
                width={220}
                height={273}
                priority
                class="mx-auto w-40 animate-nod"
              />
              <Heading as="h1" class="mt-4">
                Сагс хоосон байна
              </Heading>
              <ButtonLink href="/c/all" class="mt-6">
                Бараа харах
              </ButtonLink>
            </Patch>
          }
        >
          <Heading as="h1">Захиалга</Heading>
          <fieldset disabled={!cart.ready()} class="contents">
            <form
              onSubmit={handleSubmit}
              novalidate
              class="mt-3 grid gap-5 lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start lg:gap-8"
            >
              <div class="lg:sticky lg:top-24 lg:order-2">
                <CheckoutBag config={config()} totals={summary()} />
              </div>
              <div class="space-y-5">
                <Show when={prefilled()}>
                  <p class="rounded-cloth bg-butter-soft px-4 py-3 text-base">
                    Өмнөх захиалгын мэдээллээр бөглөлөө. Өөр хүнийх бол{" "}
                    <TextButton onClick={startBlank}>арилгана уу</TextButton>.
                  </p>
                </Show>
                <Field
                  label="Утасны дугаар"
                  control="checkout-phone"
                  error={shownErrors().phone}
                  hint="Хүргэлтийн жолооч энэ дугаар руу залгана."
                >
                  <PhoneInput
                    id="checkout-phone"
                    big
                    value={form().phone}
                    aria-invalid={shownErrors().phone ? "true" : undefined}
                    aria-describedby="checkout-phone-error"
                    onPhone={(phone) => setField(setForm, "phone", phone)}
                  />
                </Field>

                <CheckoutDelivery
                  form={form()}
                  errors={shownErrors()}
                  eta={deliveryEta(form(), props.config, props.beforeCutoff)}
                  update={setForm}
                />

                <Field label="Тэмдэглэл" control="checkout-notes" optional>
                  <TextArea
                    id="checkout-notes"
                    rows={3}
                    value={form().notes}
                    placeholder="Жишээ нь: 18 цагаас хойш хүргээрэй, эсвэл өөр хүн авна"
                    onInput={(event) => setField(setForm, "notes", event.currentTarget.value)}
                  />
                </Field>

                <Field label="Нэр" control="checkout-name" optional>
                  <Input
                    id="checkout-name"
                    type="text"
                    autocomplete="name"
                    value={form().name}
                    onInput={(event) => setField(setForm, "name", event.currentTarget.value)}
                  />
                </Field>

                <Field label="Төлбөр">
                  <PayMethods
                    method={form().method}
                    transfer={props.config.khanAccountFull !== null}
                    onSelect={(method) => setField(setForm, "method", method)}
                  />
                </Field>

                <div class="sticky bottom-0 z-12 -mx-4 bg-canvas px-4 pt-3 pb-safe shadow-bar">
                  <Show when={submitError()}>
                    {(message) => (
                      <p role="alert" class="mb-2 font-semibold text-danger">
                        {message()}
                      </p>
                    )}
                  </Show>
                  <Button class="w-full" type="submit" disabled={busy()}>
                    {busy()
                      ? "Илгээж байна…"
                      : cart.ready()
                        ? `Төлбөр төлөх, ${money(summary().grandTotal)}`
                        : "Төлбөр төлөх"}
                  </Button>
                </div>
              </div>
            </form>
          </fieldset>
        </Show>
      </main>
      <Footer config={props.config} bare />
      <LazyCartDrawer config={props.config} />
    </div>
  );
}

export default function CheckoutPage() {
  const cached = !isServer && !isHydrating() ? readCachedCheckoutConfig() : undefined;

  const payload = createMemo(() =>
    cached
      ? { config: cached, beforeCutoff: leavesToday(cached, clock.format()) }
      : getStoreConfigAction(),
  );

  return (
    <Errored fallback={(_error, retry) => <LoadProblem retry={() => recover(retry)} />}>
      <Loading fallback={<SewingLoader />}>
        <CheckoutContent config={payload().config} beforeCutoff={payload().beforeCutoff} />
      </Loading>
    </Errored>
  );
}
