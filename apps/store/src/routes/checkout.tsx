import type { StoreConfigView } from "@amerik/contracts";
import { digits, money } from "@amerik/sdk/format";
import { useNavigate } from "@solidjs/router";
import {
  action,
  createMemo,
  createOptimistic,
  createSignal,
  createStore,
  Errored,
  Loading,
  Show,
  untrack,
} from "solid-js";

import { Art } from "../components/Art";
import { LazyCartDrawer } from "../components/CatalogFrameView";
import { CheckoutBag } from "../components/CheckoutBag";
import { CheckoutDelivery, FieldError } from "../components/CheckoutDelivery";
import { Footer } from "../components/Footer";
import { Header } from "../components/Header";
import { PayMethods } from "../components/PayMethods";
import { CatalogSkeleton, Problem } from "../components/Problem";
import { SeoHead } from "../components/SeoHead";
import { getStoreConfigAction, placeStoreOrderAction } from "../frames/store-actions";
import { useCart } from "../lib/cart";
import type { CheckoutErrors } from "../lib/checkout-form";
import {
  checkoutErrors,
  deliveryEta,
  emptyCheckoutForm,
  firstInvalidField,
  formattedAddress,
} from "../lib/checkout-form";
import { resolveDeliveryZone } from "../lib/mongolia";

const NO_ERRORS: Partial<CheckoutErrors> = {};

const nullIfBlank = (value: string) => (value.trim().length > 0 ? value.trim() : null);

function CheckoutContent(props: { config: StoreConfigView; beforeCutoff: boolean }) {
  const cart = useCart();
  const navigate = useNavigate();
  const [form, setForm] = createStore(untrack(() => emptyCheckoutForm(props.config)));
  const [showErrors, setShowErrors] = createSignal(false);
  const [submitError, setSubmitError] = createSignal<string>();
  const [busy, setBusy] = createOptimistic(false);

  const summary = () => cart.totals(props.config, form.fulfillment);
  const errors = createMemo(() => checkoutErrors(form));
  const shownErrors = () => (showErrors() ? errors() : NO_ERRORS);

  const placeOrder = action(async function* submitCheckout() {
    setBusy(true);
    setSubmitError(undefined);
    const { method } = form;

    const result = await placeStoreOrderAction({
      phone: form.phone,
      name: nullIfBlank(form.name),
      fulfillment: form.fulfillment,
      address: formattedAddress(form),
      notes: nullIfBlank(form.notes),
      deliveryZone:
        form.fulfillment === "pickup" ? null : resolveDeliveryZone(form.region, form.district),
      lines: cart.state.items.map((item) => ({
        productId: item.product.id,
        quantity: item.quantity,
      })),
    });

    yield;

    const _handled = result.ok
      ? (cart.clearCart(), navigate(`/pay/${result.order.paymentCode}?method=${method}`))
      : setSubmitError(result.message);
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
    <div class="flex min-h-dvh flex-col bg-canvas">
      <SeoHead
        title="Захиалга — Amerik Vitamin"
        description="Захиалгын мэдээллээ бөглөөд дансаар эсвэл QPay-ээр төлнө."
        noindex
      />
      <Header bare />
      <main class="mx-auto w-full max-w-5xl flex-1 px-4 pt-4">
        <Show
          when={!cart.ready() || cart.state.items.length > 0}
          fallback={
            <div class="patch mx-auto mt-6 max-w-lg p-8 text-center">
              <Art name="s4" width={230} height={220} class="mx-auto w-40" />
              <h1 class="mid mt-4">Сагс хоосон байна</h1>
              <a href="/c/all" class="cloth mt-6">
                Бараа харах
              </a>
            </div>
          }
        >
          <h1 class="mid">Захиалга</h1>
          <fieldset disabled={!cart.ready()} class="contents">
            <form
              onSubmit={handleSubmit}
              novalidate
              class="mt-3 grid gap-5 lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start lg:gap-8"
            >
              <div class="lg:sticky lg:top-24 lg:order-2">
                <CheckoutBag
                  config={props.config}
                  totals={summary()}
                  deliveryLabel={form.fulfillment === "pickup" ? "Очиж авах" : "Хүргэлт"}
                />
              </div>
              <div class="space-y-5">
                <div class="field">
                  <label for="checkout-phone">Утасны дугаар</label>
                  <input
                    id="checkout-phone"
                    class="phone-input"
                    type="tel"
                    inputmode="numeric"
                    autocomplete="tel-national"
                    maxlength={8}
                    value={form.phone}
                    aria-invalid={shownErrors().phone ? "true" : undefined}
                    aria-describedby="checkout-phone-error"
                    placeholder="99112233"
                    onInput={(event) => {
                      const { value } = event.currentTarget;
                      setForm((draft) => {
                        draft.phone = digits(value);
                      });
                    }}
                  />
                  <FieldError anchor="checkout-phone-error" message={shownErrors().phone} />
                  <p>Хүргэлтийн жолооч энэ дугаар руу залгана.</p>
                </div>

                <CheckoutDelivery
                  form={form}
                  errors={shownErrors()}
                  deliveryFee={props.config.deliveryFee}
                  eta={deliveryEta(form, props.config, props.beforeCutoff)}
                  update={setForm}
                />

                <div class="field">
                  <label for="checkout-notes">
                    Тэмдэглэл <small>(заавал биш)</small>
                  </label>
                  <textarea
                    id="checkout-notes"
                    rows={3}
                    value={form.notes}
                    placeholder="Жишээ нь: 18 цагаас хойш хүргээрэй, эсвэл өөр хүн авна"
                    onInput={(event) => {
                      const { value } = event.currentTarget;
                      setForm((draft) => {
                        draft.notes = value;
                      });
                    }}
                  />
                </div>

                <div class="field">
                  <label for="checkout-name">
                    Нэр <small>(заавал биш)</small>
                  </label>
                  <input
                    id="checkout-name"
                    type="text"
                    autocomplete="name"
                    value={form.name}
                    onInput={(event) => {
                      const { value } = event.currentTarget;
                      setForm((draft) => {
                        draft.name = value;
                      });
                    }}
                  />
                </div>

                <div class="field">
                  <span class="label">Төлбөр</span>
                  <PayMethods
                    method={form.method}
                    transfer={props.config.khanAccountFull !== null}
                    onSelect={(method) =>
                      setForm((draft) => {
                        draft.method = method;
                      })
                    }
                  />
                </div>

                <div class="paybar">
                  <Show when={submitError()}>
                    {(message) => (
                      <p role="alert" class="mb-2 font-semibold text-danger">
                        {message()}
                      </p>
                    )}
                  </Show>
                  <button type="submit" class="cloth" disabled={busy()}>
                    {busy()
                      ? "Илгээж байна…"
                      : cart.ready()
                        ? `Төлбөр төлөх, ${money(summary().grandTotal)}`
                        : "Төлбөр төлөх"}
                  </button>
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
  const payload = createMemo(() => getStoreConfigAction());

  return (
    <Errored fallback={() => <Problem />}>
      <Loading fallback={<CatalogSkeleton />}>
        <CheckoutContent config={payload().config} beforeCutoff={payload().beforeCutoff} />
      </Loading>
    </Errored>
  );
}
