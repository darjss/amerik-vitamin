import type { StoreConfigView } from "@amerik/contracts";
import { digits, money } from "@amerik/sdk/format";
import { useNavigate } from "@solidjs/router";
import {
  action,
  createMemo,
  createOptimistic,
  createSignal,
  Errored,
  For,
  Loading,
  Show,
} from "solid-js";

import { CartDrawer } from "../components/CartDrawer";
import { Footer } from "../components/Footer";
import { Header } from "../components/Header";
import { CatalogSkeleton, Problem } from "../components/Problem";
import { SeoHead } from "../components/SeoHead";
import { StoreImage } from "../components/StoreImage";
import { getStoreConfigAction, placeStoreOrderAction } from "../frames/store-actions";
import { useCart } from "../lib/cart";
import { AIMAGS, isRemoteDistrict, resolveDeliveryZone, UB_DISTRICTS } from "../lib/mongolia";
import {
  bundleDiscountPct,
  bundleLineUnitPrice,
  formatCutoffTime,
  isValidPhone,
} from "../lib/store-format";

type Region = "ub" | "aimag";

type CheckoutFulfillment = "courier" | "pickup";

function CheckoutContent(props: { config: StoreConfigView; beforeCutoff: boolean }) {
  const cart = useCart();
  const navigate = useNavigate();

  const [phone, setPhone] = createSignal("");
  const [customerName, setCustomerName] = createSignal("");
  const [fulfillment, setFulfillment] = createSignal<CheckoutFulfillment>("courier");
  const [region, setRegion] = createSignal<Region>("ub");
  const [district, setDistrict] = createSignal("");
  const [address, setAddress] = createSignal("");
  const [aimag, setAimag] = createSignal("");
  const [aimagNote, setAimagNote] = createSignal("");
  const [notes, setNotes] = createSignal("");
  const [showErrors, setShowErrors] = createSignal(false);
  const [submitError, setSubmitError] = createSignal<string>();
  const [busy, setBusy] = createOptimistic(false);

  const isPickup = () => fulfillment() === "pickup";
  const summary = () => cart.totals(props.config, fulfillment());

  const phoneError = () =>
    isValidPhone(phone())
      ? undefined
      : "8 оронтой утасны дугаар оруулна уу (6, 7, 8, 9-өөр эхэлнэ)";

  const districtError = () =>
    !isPickup() && region() === "ub" && district().length === 0 ? "Дүүргээ сонгоно уу" : undefined;

  const addressError = () =>
    !isPickup() && region() === "ub" && address().trim().length < 5
      ? "Хороо, байр, орц, тоотоо дэлгэрэнгүй бичнэ үү"
      : undefined;

  const aimagError = () =>
    !isPickup() && region() === "aimag" && aimag().length === 0 ? "Аймгаа сонгоно уу" : undefined;

  const hasValidationErrors = () =>
    Boolean(phoneError() || districtError() || addressError() || aimagError());

  const deliveryEtaText = () => {
    const cutoff = formatCutoffTime(props.config);

    return isPickup()
      ? "Ирж авах · төлбөр баталгаажмагц бид тантай утсаар эсвэл Facebook хуудсаар холбогдож хаяг, цаг тохирно"
      : region() === "aimag"
        ? props.beforeCutoff
          ? `${cutoff} хүртэл төлбөр баталгаажвал өнөөдөр Замын Унаагаар илгээнэ`
          : `${cutoff} өнгөрсөн тул маргааш Замын Унаагаар илгээнэ`
        : isRemoteDistrict(district())
          ? "Алслагдсан дүүрэг · маргааш 14:00–21:00 хүргэнэ"
          : props.beforeCutoff
            ? `${cutoff} хүртэл төлбөр баталгаажвал өнөөдөр хүргэлтэнд гарна`
            : `${cutoff} өнгөрсөн · маргааш хүргэлтэнд гарна`;
  };

  const formattedAddress = () => {
    const detail = aimagNote().trim();

    return isPickup()
      ? undefined
      : region() === "ub"
        ? `${district()} дүүрэг, ${address().trim()}`
        : detail.length > 0
          ? `${aimag()} аймаг · Замын унаа (${detail})`
          : `${aimag()} аймаг · Замын унаа`;
  };

  const placeOrder = action(async function* submitCheckout() {
    setBusy(true);
    setSubmitError(undefined);

    const lines = cart.state.items.map((item) => ({
      productId: item.product.id,
      quantity: item.quantity,
    }));

    const trimmedName = customerName().trim();
    const trimmedNotes = notes().trim();

    const result = await placeStoreOrderAction({
      phone: phone(),
      name: trimmedName.length > 0 ? trimmedName : null,
      fulfillment: fulfillment(),
      address: formattedAddress() ?? null,
      notes: trimmedNotes.length > 0 ? trimmedNotes : null,
      deliveryZone: isPickup() ? null : resolveDeliveryZone(region(), district()),
      lines,
    });

    yield;

    const _handled = result.ok
      ? (cart.clearCart(), navigate(`/pay/${result.order.paymentCode}`))
      : setSubmitError(result.message);
  });

  const handleSubmit = (event: SubmitEvent) => {
    event.preventDefault();
    setShowErrors(true);

    return hasValidationErrors() || cart.state.items.length === 0 ? undefined : void placeOrder();
  };

  return (
    <div class="flex min-h-dvh flex-col bg-canvas">
      <SeoHead
        title="Захиалга баталгаажуулах — Amerik Vitamin"
        description="Нэг дэлгэцийн түргэн захиалга. Урьдчилсан төлбөр (QPay, Хаан банк)."
      />
      <Header config={props.config} beforeCutoff={props.beforeCutoff} />

      <main class="mx-auto w-full max-w-2xl flex-1 px-4 pb-12 pt-5 sm:px-6 sm:pt-7">
        <div class="flex items-center justify-between gap-2">
          <a href="/" class="text-[13px] font-medium text-ink-muted no-underline hover:text-ink">
            ← Каталог руу буцах
          </a>
          <span class="text-[12px] text-ink-muted">Бүртгэл шаардлагагүй · 1 дэлгэц</span>
        </div>

        <h1 class="mt-3 text-[24px] font-bold tracking-tight text-ink sm:text-[28px]">Захиалга</h1>

        <div
          class={
            props.beforeCutoff
              ? "mt-3 flex items-center gap-2 rounded-2xl border border-accent/25 bg-accent-soft px-4 py-2.5 text-[13px] font-medium text-accent"
              : "mt-3 flex items-center gap-2 rounded-2xl border border-line bg-surface px-4 py-2.5 text-[13px] font-medium text-ink-muted"
          }
        >
          <span class="h-2 w-2 shrink-0 rounded-full bg-current" />
          <span>{deliveryEtaText()}</span>
        </div>

        <Show
          when={cart.state.items.length > 0}
          fallback={
            <div class="mt-6 rounded-2xl border border-line bg-surface p-8 text-center">
              <p class="text-[15px] font-semibold text-ink">Таны сагс хоосон байна</p>
              <p class="mt-1 text-[13px] text-ink-muted">
                Каталогоос бүтээгдэхүүнээ сонгоод захиалгаа үргэлжлүүлнэ үү.
              </p>
              <a
                href="/"
                class="mt-5 inline-flex h-11 items-center justify-center rounded-full bg-ink px-6 text-[13.5px] font-semibold text-surface no-underline"
              >
                Бүтээгдэхүүн сонгох
              </a>
            </div>
          }
        >
          <form onSubmit={handleSubmit} novalidate class="mt-5 space-y-5">
            <section class="rounded-2xl border border-line bg-surface p-4 sm:p-5">
              <div class="flex items-center justify-between gap-2">
                <h2 class="text-[13px] font-bold uppercase tracking-wide text-ink-muted">
                  Таны сагс · {summary().totalBottles} ш
                </h2>
                <span class="text-[12px] font-medium text-accent tabular-nums">
                  2 ш -{props.config.bundle2DiscountPct}% · 3+ ш -{props.config.bundle3DiscountPct}%
                </span>
              </div>

              <ul class="mt-3 divide-y divide-line">
                <For each={cart.state.items} keyed={(item) => item.product.id}>
                  {(item) => {
                    const linePct = () => bundleDiscountPct(item().quantity, props.config);

                    const lineUnit = () =>
                      bundleLineUnitPrice(item().product.price, item().quantity, props.config);

                    const lineFull = () => item().product.price * item().quantity;
                    const lineTotal = () => lineUnit() * item().quantity;

                    return (
                      <li class="flex items-center gap-3 py-3.5">
                        <a
                          href={`/p/${item().product.slug}`}
                          class="h-16 w-14 shrink-0 rounded-xl border border-line bg-surface p-1.5"
                        >
                          <StoreImage
                            src={item().product.image ?? undefined}
                            alt={item().product.nameMn}
                            width={100}
                          />
                        </a>

                        <div class="min-w-0 flex-1">
                          <div class="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                            {item().product.brandName}
                          </div>
                          <div class="truncate text-[14px] font-semibold text-ink">
                            {item().product.nameMn}
                          </div>

                          <div class="mt-2 flex items-center justify-between gap-2">
                            <div class="inline-flex items-center rounded-full border border-line bg-canvas">
                              <button
                                type="button"
                                aria-label="Тоо багасгах"
                                onClick={() =>
                                  cart.setQuantity(item().product.id, item().quantity - 1)
                                }
                                class="flex h-8 w-8 items-center justify-center text-[15px] font-semibold text-ink"
                              >
                                −
                              </button>
                              <span class="min-w-7 text-center text-[13px] font-semibold tabular-nums">
                                {item().quantity}
                              </span>
                              <button
                                type="button"
                                aria-label="Тоо нэмэх"
                                onClick={() =>
                                  cart.setQuantity(item().product.id, item().quantity + 1)
                                }
                                class="flex h-8 w-8 items-center justify-center text-[15px] font-semibold text-ink"
                              >
                                +
                              </button>
                            </div>

                            <div class="text-right tabular-nums">
                              <div class="text-[14px] font-bold text-ink">{money(lineTotal())}</div>
                              <Show when={linePct() > 0}>
                                <div class="text-[11px] text-accent">
                                  <span class="text-ink-muted line-through">
                                    {money(lineFull())}
                                  </span>{" "}
                                  -{linePct()}%
                                </div>
                              </Show>
                            </div>
                          </div>
                        </div>
                      </li>
                    );
                  }}
                </For>
              </ul>

              <div class="mt-3 space-y-1.5 border-t border-line pt-3.5 text-[14px]">
                <div class="flex justify-between">
                  <span class="text-ink-muted">Барааны дүн</span>
                  <span class="tabular-nums">{money(summary().subtotal)}</span>
                </div>
                <Show when={summary().discountAmount > 0}>
                  <div class="flex justify-between text-accent">
                    <span class="font-medium">Багцын хөнгөлөлт</span>
                    <span class="font-semibold tabular-nums">
                      -{money(summary().discountAmount)}
                    </span>
                  </div>
                </Show>
                <div class="flex justify-between">
                  <span class="text-ink-muted">
                    {isPickup()
                      ? "Ирж авах"
                      : region() === "aimag"
                        ? "Хүргэлт (Замын унаа)"
                        : "Хүргэлт (Улаанбаатар)"}
                  </span>
                  <span class="tabular-nums">{money(summary().deliveryFee)}</span>
                </div>
                <div class="flex justify-between border-t border-line pt-2.5 text-[17px] font-bold">
                  <span>Нийт төлөх</span>
                  <span class="tabular-nums">{money(summary().grandTotal)}</span>
                </div>
              </div>
            </section>

            <section class="space-y-4 rounded-2xl border border-line bg-surface p-4 sm:p-5">
              <h2 class="text-[13px] font-bold uppercase tracking-wide text-ink-muted">
                Хүргэлтийн мэдээлэл
              </h2>

              <div class="space-y-1.5">
                <label for="checkout-phone" class="block text-[13px] font-semibold text-ink">
                  Утасны дугаар
                </label>
                <input
                  id="checkout-phone"
                  type="tel"
                  inputmode="numeric"
                  autocomplete="tel"
                  maxlength={8}
                  value={phone()}
                  onInput={(event) => {
                    setPhone(digits(event.currentTarget.value));
                    setSubmitError(undefined);
                  }}
                  placeholder="99112233"
                  class={
                    showErrors() && phoneError()
                      ? "h-12 w-full rounded-xl border-2 border-danger bg-canvas px-3.5 text-[16px] tabular-nums text-ink focus:outline-none"
                      : isValidPhone(phone())
                        ? "h-12 w-full rounded-xl border border-accent bg-canvas px-3.5 text-[16px] tabular-nums text-ink focus:border-ink focus:outline-none"
                        : "h-12 w-full rounded-xl border border-line bg-canvas px-3.5 text-[16px] tabular-nums text-ink focus:border-ink focus:outline-none"
                  }
                />
                <Show
                  when={showErrors() && phoneError()}
                  fallback={
                    <p class="text-[12px] text-ink-muted">
                      Төлбөрийн баталгаа болон хүргэлтийн мэдээлэл энэ дугаарт SMS-ээр ирнэ.
                    </p>
                  }
                >
                  {(msg) => <p class="text-[12px] font-medium text-danger">{msg()}</p>}
                </Show>
              </div>

              <div class="space-y-1.5">
                <label for="checkout-name" class="block text-[13px] font-semibold text-ink">
                  Нэр <span class="font-normal text-ink-muted">(заавал биш)</span>
                </label>
                <input
                  id="checkout-name"
                  type="text"
                  autocomplete="name"
                  value={customerName()}
                  onInput={(event) => {
                    setCustomerName(event.currentTarget.value);
                  }}
                  placeholder="Таны нэр"
                  class="h-12 w-full rounded-xl border border-line bg-canvas px-3.5 text-[16px] text-ink focus:border-ink focus:outline-none"
                />
              </div>

              <div class="space-y-1.5">
                <span class="block text-[13px] font-semibold text-ink">Авах хэлбэр</span>
                <div
                  role="radiogroup"
                  aria-label="Авах хэлбэр"
                  class="grid grid-cols-2 gap-1.5 rounded-xl border border-line bg-canvas p-1"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={!isPickup() ? "true" : "false"}
                    onClick={() => {
                      setFulfillment("courier");
                    }}
                    class={
                      !isPickup()
                        ? "h-11 rounded-lg bg-surface text-[13.5px] font-semibold text-ink shadow-xs ring-1 ring-line tabular-nums"
                        : "h-11 rounded-lg text-[13.5px] font-medium text-ink-muted tabular-nums"
                    }
                  >
                    Хүргэлтээр ({money(props.config.deliveryFee)})
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={isPickup() ? "true" : "false"}
                    onClick={() => {
                      setFulfillment("pickup");
                    }}
                    class={
                      isPickup()
                        ? "h-11 rounded-lg bg-surface text-[13.5px] font-semibold text-ink shadow-xs ring-1 ring-line tabular-nums"
                        : "h-11 rounded-lg text-[13.5px] font-medium text-ink-muted tabular-nums"
                    }
                  >
                    Ирж авах ({money(0)})
                  </button>
                </div>
              </div>

              <Show
                when={!isPickup()}
                fallback={
                  <div class="rounded-xl border border-accent/25 bg-accent-soft px-3.5 py-2.5 text-[13px] text-ink">
                    Хүргэлтийн төлбөр <b>{money(0)}</b>. Төлбөр баталгаажмагц ирж авах хаяг, цагийг
                    утсаар эсвэл Facebook хуудсаар тохирно.
                  </div>
                }
              >
                <div class="space-y-4">
                  <div class="space-y-1.5">
                    <span class="block text-[13px] font-semibold text-ink">Хүргэх бүс</span>
                    <div
                      role="radiogroup"
                      aria-label="Хүргэх бүс"
                      class="grid grid-cols-2 gap-1.5 rounded-xl border border-line bg-canvas p-1"
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={region() === "ub" ? "true" : "false"}
                        onClick={() => {
                          setRegion("ub");
                        }}
                        class={
                          region() === "ub"
                            ? "h-11 rounded-lg bg-surface text-[13.5px] font-semibold text-ink shadow-xs ring-1 ring-line"
                            : "h-11 rounded-lg text-[13.5px] font-medium text-ink-muted"
                        }
                      >
                        Улаанбаатар
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={region() === "aimag" ? "true" : "false"}
                        onClick={() => {
                          setRegion("aimag");
                        }}
                        class={
                          region() === "aimag"
                            ? "h-11 rounded-lg bg-surface text-[13.5px] font-semibold text-ink shadow-xs ring-1 ring-line"
                            : "h-11 rounded-lg text-[13.5px] font-medium text-ink-muted"
                        }
                      >
                        Хөдөө орон нутаг
                      </button>
                    </div>
                  </div>

                  <Show
                    when={region() === "ub"}
                    fallback={
                      <div class="space-y-3.5">
                        <div class="space-y-1.5">
                          <label
                            for="checkout-aimag"
                            class="block text-[13px] font-semibold text-ink"
                          >
                            Аймаг
                          </label>
                          <select
                            id="checkout-aimag"
                            value={aimag()}
                            onChange={(event) => {
                              setAimag(event.currentTarget.value);
                            }}
                            class={
                              showErrors() && aimagError()
                                ? "h-12 w-full rounded-xl border-2 border-danger bg-canvas px-3.5 text-[16px] text-ink focus:outline-none"
                                : "h-12 w-full rounded-xl border border-line bg-canvas px-3.5 text-[16px] text-ink focus:border-ink focus:outline-none"
                            }
                          >
                            <option value="">Аймгаа сонгоно уу</option>
                            <For each={AIMAGS} keyed={false}>
                              {(name) => <option value={name()}>{name()}</option>}
                            </For>
                          </select>
                          <Show when={showErrors() && aimagError()}>
                            {(msg) => <p class="text-[12px] font-medium text-danger">{msg()}</p>}
                          </Show>
                        </div>

                        <div class="space-y-1.5">
                          <label
                            for="checkout-aimag-note"
                            class="block text-[13px] font-semibold text-ink"
                          >
                            Замын унаа / хүлээн авагчийн мэдээлэл
                          </label>
                          <textarea
                            id="checkout-aimag-note"
                            rows={2}
                            value={aimagNote()}
                            onInput={(event) => {
                              setAimagNote(event.currentTarget.value);
                            }}
                            placeholder="Жнь: Драгон төвөөс унаанд өгөх, сум / хүлээн авагчийн нэр"
                            class="w-full rounded-xl border border-line bg-canvas px-3.5 py-2.5 text-[16px] text-ink focus:border-ink focus:outline-none"
                          />
                          <p class="text-[12px] text-ink-muted">
                            Драгон төвөөс Замын Унаагаар илгээж, жолоочийн дугаарыг SMS-ээр явуулна.
                          </p>
                        </div>
                      </div>
                    }
                  >
                    <div class="space-y-3.5">
                      <div class="space-y-1.5">
                        <label
                          for="checkout-district"
                          class="block text-[13px] font-semibold text-ink"
                        >
                          Дүүрэг
                        </label>
                        <select
                          id="checkout-district"
                          value={district()}
                          onChange={(event) => {
                            setDistrict(event.currentTarget.value);
                          }}
                          class={
                            showErrors() && districtError()
                              ? "h-12 w-full rounded-xl border-2 border-danger bg-canvas px-3.5 text-[16px] text-ink focus:outline-none"
                              : "h-12 w-full rounded-xl border border-line bg-canvas px-3.5 text-[16px] text-ink focus:border-ink focus:outline-none"
                          }
                        >
                          <option value="">Дүүргээ сонгоно уу</option>
                          <For each={UB_DISTRICTS} keyed={false}>
                            {(name) => <option value={name()}>{name()}</option>}
                          </For>
                        </select>
                        <Show when={showErrors() && districtError()}>
                          {(msg) => <p class="text-[12px] font-medium text-danger">{msg()}</p>}
                        </Show>
                      </div>

                      <div class="space-y-1.5">
                        <label
                          for="checkout-address"
                          class="block text-[13px] font-semibold text-ink"
                        >
                          Дэлгэрэнгүй хаяг
                        </label>
                        <textarea
                          id="checkout-address"
                          rows={2}
                          value={address()}
                          onInput={(event) => {
                            setAddress(event.currentTarget.value);
                          }}
                          placeholder="Хороо, хотхон, байр, орц, давхар, тоот"
                          class={
                            showErrors() && addressError()
                              ? "w-full rounded-xl border-2 border-danger bg-canvas px-3.5 py-2.5 text-[16px] text-ink focus:outline-none"
                              : "w-full rounded-xl border border-line bg-canvas px-3.5 py-2.5 text-[16px] text-ink focus:border-ink focus:outline-none"
                          }
                        />
                        <Show when={showErrors() && addressError()}>
                          {(msg) => <p class="text-[12px] font-medium text-danger">{msg()}</p>}
                        </Show>
                      </div>
                    </div>
                  </Show>
                </div>
              </Show>

              <div class="space-y-1.5">
                <label for="checkout-notes" class="block text-[13px] font-semibold text-ink">
                  Нэмэлт тэмдэглэл <span class="font-normal text-ink-muted">(заавал биш)</span>
                </label>
                <input
                  id="checkout-notes"
                  type="text"
                  value={notes()}
                  onInput={(event) => {
                    setNotes(event.currentTarget.value);
                  }}
                  placeholder="Жнь: 18:00 цагаас хойш залгаарай"
                  class="h-12 w-full rounded-xl border border-line bg-canvas px-3.5 text-[16px] text-ink focus:border-ink focus:outline-none"
                />
              </div>
            </section>

            <div class="rounded-2xl border border-line bg-surface px-4 py-3.5">
              <div class="flex items-start gap-3">
                <span class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-[11px] font-bold text-surface">
                  ✓
                </span>
                <div>
                  <div class="text-[13.5px] font-semibold text-ink">
                    Урьдчилсан төлбөр (QPay · Хаан банк)
                  </div>
                  <p class="mt-0.5 text-[12.5px] text-ink-muted">
                    Дараагийн дэлгэц дээр QPay болон Хаан банкны дансаар төлмөгц захиалга автоматаар
                    баталгаажиж хүргэлтэнд орно.
                  </p>
                </div>
              </div>
            </div>

            <Show when={submitError()}>
              {(message) => (
                <div
                  role="alert"
                  class="rounded-2xl border border-danger/30 bg-danger-soft px-4 py-3 text-[13.5px] font-medium text-danger"
                >
                  {message()}
                </div>
              )}
            </Show>

            <button
              type="submit"
              disabled={busy()}
              class="flex h-13 w-full items-center justify-center rounded-2xl bg-ink px-5 text-[15px] font-semibold text-surface transition hover:bg-ink/90 active:scale-[0.99] disabled:opacity-55"
            >
              {busy()
                ? "Захиалга үүсгэж байна..."
                : `Төлбөр рүү үргэлжлүүлэх · ${money(summary().grandTotal)}`}
            </button>
          </form>
        </Show>
      </main>

      <Footer config={props.config} />
      <CartDrawer config={props.config} />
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
