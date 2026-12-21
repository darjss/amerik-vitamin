import { Phone } from "@amerik/contracts";
import type {
  ProductLabel,
  StoreConfigView,
  StoreProductCard,
  StoreProductDetail,
} from "@amerik/contracts";
import { useNavigate, useParams } from "@solidjs/router";
import { getRequestEvent, isServer } from "@solidjs/web";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import {
  createEffect,
  createMemo,
  createSignal,
  Errored,
  For,
  Loading,
  Show,
  untrack,
} from "solid-js";

import { ApiClient } from "../../api/client";
import { createWrite, runEffect } from "../../api/solid-effect";
import { useCart } from "../../cart";
import { CartDrawer } from "../../components/CartDrawer";
import { Footer } from "../../components/Footer";
import { Header } from "../../components/Header";
import { CatalogSkeleton, Problem } from "../../components/Problem";
import { ProductCard } from "../../components/ProductCard";
import { SeoHead } from "../../components/SeoHead";
import { StoreImage } from "../../components/StoreImage";
import {
  bundleQuote,
  digitsOnly,
  formText,
  isValidPhone,
  money,
  productStockState,
  stockLabel,
} from "../../format";

const BUNDLE_COUNTS = [1, 2, 3] as const;

const buildProductJsonLd = (product: StoreProductDetail) =>
  JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.nameMn,
    alternateName: product.name,
    brand: { "@type": "Brand", name: product.brandName },
    image: product.images,
    gtin: product.gtin ?? undefined,
    offers: {
      "@type": "Offer",
      priceCurrency: "MNT",
      price: product.price,
      availability:
        product.stock !== null && product.stock <= 0
          ? "https://schema.org/OutOfStock"
          : "https://schema.org/InStock",
      url: `https://amerikvitamin.mn/p/${product.slug}`,
    },
  });

function RedirectToSlug(props: { targetSlug: string }) {
  const navigate = useNavigate();

  const _ssrRedirect = isServer
    ? (() => {
        const event = getRequestEvent();
        const target = untrack(() => props.targetSlug);

        return event
          ? ((event.response.status = 301),
            event.response.headers.set("Location", `/p/${target}`),
            true)
          : false;
      })()
    : false;

  createEffect(
    () => props.targetSlug,
    (targetSlug) => {
      navigate(`/p/${targetSlug}`, { replace: true });
    },
  );

  return (
    <div class="mx-auto max-w-md px-4 py-16 text-center">
      <p class="text-[14px] text-ink-muted">Шинэ хаяг руу шилжүүлж байна...</p>
      <a
        href={`/p/${props.targetSlug}`}
        class="mt-4 inline-flex h-10 items-center justify-center rounded-full bg-ink px-5 text-[13px] font-semibold text-surface no-underline"
      >
        Үргэлжлүүлэх
      </a>
    </div>
  );
}

function ProductGallery(props: { product: StoreProductDetail }) {
  const [selectedIndex, setSelectedIndex] = createSignal(0);

  const activeImage = () => props.product.images[selectedIndex()] ?? props.product.images[0];

  return (
    <div class="flex flex-col gap-3">
      <div class="aspect-square w-full overflow-hidden rounded-3xl border border-line bg-surface p-6 sm:p-10">
        <StoreImage
          src={activeImage()}
          alt={`${props.product.brandName} ${props.product.name}`}
          width={640}
          eager
        />
      </div>

      <Show when={props.product.images.length > 1}>
        <div class="no-scrollbar flex gap-2 overflow-x-auto pb-1">
          <For each={props.product.images} keyed={false}>
            {(src, index) => (
              <button
                type="button"
                aria-label={`Зураг ${index + 1}`}
                onClick={() => {
                  setSelectedIndex(index);
                }}
                class={
                  selectedIndex() === index
                    ? "h-16 w-16 shrink-0 overflow-hidden rounded-xl border-2 border-ink bg-surface p-1.5"
                    : "h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-line bg-surface p-1.5 hover:border-ink/30"
                }
              >
                <StoreImage src={src()} alt={`${props.product.nameMn} ${index + 1}`} width={120} />
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}

function BundleSelector(props: {
  product: StoreProductDetail;
  config: StoreConfigView;
  selectedQty: number;
  onSelect: (qty: number) => void;
}) {
  const maxStock = () => (props.product.stock === null ? 99 : Math.max(0, props.product.stock));

  return (
    <div class="space-y-2">
      <div class="text-[12px] font-semibold uppercase tracking-wide text-ink-muted">
        Багц сонгох
      </div>
      <div class="grid gap-2">
        <For each={BUNDLE_COUNTS} keyed={false}>
          {(qty) => {
            const quote = () => bundleQuote(props.product.price, qty(), props.config);
            const allowed = () => qty() <= maxStock();
            const checked = () => props.selectedQty === qty();

            const title = () =>
              qty() === 1 ? "1 ширхэг" : `${qty()} ширхэг · -${quote().discountPct}%`;

            return (
              <button
                type="button"
                role="radio"
                aria-checked={checked() ? "true" : "false"}
                disabled={!allowed()}
                onClick={() => {
                  props.onSelect(qty());
                }}
                class={
                  checked()
                    ? "relative flex w-full items-center justify-between gap-3 rounded-2xl border-2 border-ink bg-surface px-4 py-3 text-left transition disabled:cursor-not-allowed disabled:opacity-45"
                    : "relative flex w-full items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-left transition hover:border-ink/30 disabled:cursor-not-allowed disabled:opacity-45"
                }
              >
                <div class="flex items-center gap-3">
                  <span
                    class={
                      checked()
                        ? "h-4.5 w-4.5 shrink-0 rounded-full border-[5px] border-ink bg-surface"
                        : "h-4.5 w-4.5 shrink-0 rounded-full border-2 border-line bg-surface"
                    }
                  />
                  <div>
                    <div class="text-[14px] font-semibold text-ink">{title()}</div>
                    <div class="text-[12px] text-ink-muted tabular-nums">
                      {!allowed()
                        ? `Үлдэгдэл ${maxStock()} ш · хүрэлцэхгүй`
                        : quote().saved > 0
                          ? `${money(quote().saved)} хэмнэнэ`
                          : "Стандарт үнэ"}
                    </div>
                  </div>
                </div>

                <div class="text-right tabular-nums">
                  <div class="text-[15px] font-bold text-ink">{money(quote().total)}</div>
                  <Show when={quote().saved > 0}>
                    <div class="text-[11.5px] text-ink-muted line-through">
                      {money(quote().full)}
                    </div>
                  </Show>
                </div>
              </button>
            );
          }}
        </For>
      </div>
    </div>
  );
}

function RestockWaitlist(props: { productId: StoreProductDetail["id"] }) {
  const [phoneInput, setPhoneInput] = createSignal("");
  const [submittedPhone, setSubmittedPhone] = createSignal<string>();
  const [validationError, setValidationError] = createSignal<string>();
  const { write, busy, failed, setFailed } = createWrite();

  const submit = (productId: StoreProductDetail["id"]) => {
    const clean = digitsOnly(phoneInput());
    setFailed(undefined);

    const decoded = Schema.decodeUnknownOption(Phone)(clean);

    return isValidPhone(clean) && Option.isSome(decoded)
      ? (setValidationError(undefined),
        void write(
          ApiClient.use((api) => api.subscribeRestockWaitlist({ productId, phone: decoded.value })),
          () => {
            setSubmittedPhone(clean);
          },
        ))
      : setValidationError("8 оронтой утасны дугаар оруулна уу (6, 7, 8, 9-өөр эхэлнэ).");
  };

  return (
    <div class="rounded-2xl border border-warn/30 bg-warn-soft/70 p-4">
      <h2 class="text-[15px] font-bold text-ink">Бараа ирэхэд SMS авах</h2>
      <Show
        when={submittedPhone()}
        fallback={
          <>
            <p class="mt-1 text-[13px] text-ink-muted">
              Утасны дугаараа үлдээнэ үү. Нөөцөд орсон даруйд мэдэгдэл илгээнэ.
            </p>
            <div class="mt-3 flex gap-2">
              <input
                type="tel"
                inputmode="numeric"
                maxlength={8}
                value={phoneInput()}
                onInput={(event) => {
                  setPhoneInput(digitsOnly(event.currentTarget.value));
                  setValidationError(undefined);
                }}
                placeholder="99112233"
                aria-label="Утасны дугаар"
                class="h-11 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3.5 text-[15px] tabular-nums text-ink focus:border-ink/40 focus:outline-none"
              />
              <button
                type="button"
                disabled={busy()}
                onClick={() => submit(props.productId)}
                class="h-11 shrink-0 rounded-xl bg-ink px-4 text-[13.5px] font-semibold text-surface transition disabled:opacity-50"
              >
                {busy() ? "..." : "SMS авах"}
              </button>
            </div>
            <Show when={validationError() ?? failed()}>
              {(message) => <p class="mt-2 text-[12px] font-medium text-danger">{message()}</p>}
            </Show>
          </>
        }
      >
        {(saved) => (
          <p class="mt-1.5 text-[13.5px] font-medium text-accent">
            Бүртгэгдлээ ({saved()}). Бараа ирсэн өдөр SMS илгээнэ.
          </p>
        )}
      </Show>
    </div>
  );
}

function ProductFacts(props: { product: StoreProductDetail }) {
  const rows = () =>
    [
      ["Брэнд", props.product.brandName],
      ["Ангилал", props.product.categoryName],
      ["Хэлбэр", formText[props.product.form]],
      ["Тун", props.product.potency],
      ["Ширхэг", `${props.product.count}`],
      [
        "Нэг удаагийн хэмжээ",
        props.product.servingSize === null ? null : `${props.product.servingSize} ш`,
      ],
      ["Хэдэн удаа", props.product.servings === null ? null : `${props.product.servings}`],
      ["Өдөрт", props.product.dailyUnits === null ? null : `${props.product.dailyUnits} ш`],
      ["Амт", props.product.flavor],
      ["Бар код", props.product.gtin],
    ].flatMap(([label, value]) => (value ? [{ label, value }] : []));

  return (
    <section class="rounded-2xl border border-line bg-surface p-5">
      <h2 class="text-[15px] font-bold text-ink">Үндсэн мэдээлэл</h2>
      <dl class="mt-3 divide-y divide-line/80 text-[13.5px]">
        <For each={rows()} keyed={(row) => row.label}>
          {(row) => (
            <div class="flex items-center justify-between gap-4 py-2.5">
              <dt class="text-ink-muted">{row().label}</dt>
              <dd class="text-right font-medium text-ink">{row().value}</dd>
            </div>
          )}
        </For>
      </dl>
    </section>
  );
}

function LabelSection(props: { label: ProductLabel }) {
  return (
    <section class="rounded-2xl border border-line bg-surface p-5">
      <h2 class="text-[15px] font-bold text-ink">Найрлага</h2>
      <p class="mt-1 text-[13px] text-ink-muted">Нэг удаагийн хэмжээ: {props.label.servingSize}</p>

      <Show when={props.label.facts.length > 0}>
        <div class="mt-3 overflow-x-auto">
          <table class="w-full border-collapse text-[13.5px] tabular-nums">
            <thead class="border-b border-line text-[12px] text-ink-muted">
              <tr>
                <th class="py-2 text-left font-medium">Найрлага</th>
                <th class="py-2 text-right font-medium">Хэмжээ</th>
                <th class="py-2 pl-3 text-right font-medium">%DV</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-line/70">
              <For each={props.label.facts} keyed={false}>
                {(fact) => (
                  <tr>
                    <td class="py-2 pr-3 text-ink">{fact().name}</td>
                    <td class="py-2 text-right font-semibold text-ink">{fact().amount}</td>
                    <td class="py-2 pl-3 text-right text-ink-muted">{fact().dailyValue ?? "—"}</td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
      </Show>

      <Show when={props.label.otherIngredients.length > 0}>
        <div class="mt-4">
          <h3 class="text-[12.5px] font-semibold text-ink">Бусад найрлага</h3>
          <p class="mt-1 text-[13px] text-ink-muted">{props.label.otherIngredients.join(", ")}</p>
        </div>
      </Show>

      <Show when={props.label.allergens.length > 0}>
        <div class="mt-3">
          <h3 class="text-[12.5px] font-semibold text-ink">Харшил үүсгэгч</h3>
          <p class="mt-1 text-[13px] text-ink-muted">{props.label.allergens.join(", ")}</p>
        </div>
      </Show>

      <Show when={props.label.suggestedUse}>
        {(use) => (
          <div class="mt-3">
            <h3 class="text-[12.5px] font-semibold text-ink">Хэрэглэх заавар</h3>
            <p class="mt-1 text-[13px] text-ink-muted">{use()}</p>
          </div>
        )}
      </Show>

      <Show when={props.label.warnings}>
        {(warn) => (
          <div class="mt-3">
            <h3 class="text-[12.5px] font-semibold text-ink">Анхааруулга</h3>
            <p class="mt-1 text-[13px] text-ink-muted">{warn()}</p>
          </div>
        )}
      </Show>
    </section>
  );
}

function ProductDetailContent(props: {
  product: StoreProductDetail;
  twins: ReadonlyArray<StoreProductCard>;
  storeConfig: StoreConfigView;
}) {
  const cart = useCart();
  const [selectedQty, setSelectedQty] = createSignal(1);

  const stockState = () => productStockState(props.product.stock);
  const outOfStock = () => stockState() === "out";
  const quote = () => bundleQuote(props.product.price, selectedQty(), props.storeConfig);

  return (
    <div class="flex min-h-dvh flex-col bg-canvas">
      <SeoHead
        title={`${props.product.nameMn} — ${props.product.brandName} | Amerik Vitamin`}
        description={`${props.product.brandName} ${props.product.name}. ${props.product.count} ш ${formText[props.product.form]}. ${money(props.product.price)}.`}
        jsonLd={buildProductJsonLd(props.product)}
      />
      <Header config={props.storeConfig} />

      <main class="mx-auto w-full max-w-6xl flex-1 px-4 pb-12 pt-5 sm:px-6 sm:pt-8">
        <nav class="mb-5 flex flex-wrap items-center gap-1.5 text-[12.5px] text-ink-muted">
          <a href="/" class="no-underline hover:text-ink">
            Нүүр
          </a>
          <span>/</span>
          <a href={`/c/${props.product.categorySlug}`} class="no-underline hover:text-ink">
            {props.product.categoryName}
          </a>
          <span>/</span>
          <a href={`/b/${props.product.brandSlug}`} class="no-underline hover:text-ink">
            {props.product.brandName}
          </a>
        </nav>

        <div class="grid gap-8 lg:grid-cols-[minmax(0,1fr)_420px]">
          <ProductGallery product={props.product} />

          <div class="flex flex-col gap-5">
            <div>
              <a
                href={`/b/${props.product.brandSlug}`}
                class="text-[12px] font-bold uppercase tracking-wider text-ink-muted no-underline hover:text-ink"
              >
                {props.product.brandName}
              </a>
              <h1 class="mt-1 text-[24px] font-bold leading-tight tracking-tight text-ink sm:text-[28px]">
                {props.product.nameMn}
              </h1>
              <p class="mt-1 text-[14px] text-ink-muted">{props.product.name}</p>

              <div class="mt-3 flex flex-wrap items-center gap-2.5">
                <span class="text-[28px] font-bold tabular-nums tracking-tight text-ink">
                  {money(props.product.price)}
                </span>
                <span
                  class={Match.value(stockState()).pipe(
                    Match.when(
                      "out",
                      () =>
                        "inline-flex items-center gap-1.5 rounded-full border border-danger/25 bg-danger-soft px-2.5 py-1 text-[12px] font-semibold text-danger",
                    ),
                    Match.when(
                      "low",
                      () =>
                        "inline-flex items-center gap-1.5 rounded-full border border-warn/25 bg-warn-soft px-2.5 py-1 text-[12px] font-semibold text-warn",
                    ),
                    Match.when(
                      "in",
                      () =>
                        "inline-flex items-center gap-1.5 rounded-full border border-accent/25 bg-accent-soft px-2.5 py-1 text-[12px] font-semibold text-accent",
                    ),
                    Match.exhaustive,
                  )}
                >
                  <span class="h-1.5 w-1.5 rounded-full bg-current" />
                  {stockLabel(props.product.stock)}
                </span>
              </div>
            </div>

            <Show when={!outOfStock()} fallback={<RestockWaitlist productId={props.product.id} />}>
              <BundleSelector
                product={props.product}
                config={props.storeConfig}
                selectedQty={selectedQty()}
                onSelect={setSelectedQty}
              />

              <button
                type="button"
                onClick={() => {
                  cart.addItem(props.product, selectedQty());
                  cart.openCart();
                }}
                class="flex h-13 w-full items-center justify-center rounded-2xl bg-ink px-5 text-[15px] font-semibold text-surface transition hover:bg-ink/90 active:scale-[0.99]"
              >
                Сагсанд нэмэх · {money(quote().total)}
              </button>

              <p class="text-center text-[12.5px] text-ink-muted tabular-nums">
                УБ хүргэлт {money(props.storeConfig.deliveryFee)}
              </p>
            </Show>
          </div>
        </div>

        <Show when={outOfStock() && props.twins.length > 0}>
          <section class="mt-10">
            <h2 class="text-[19px] font-bold tracking-tight text-ink">Төстэй бүтээгдэхүүн</h2>
            <p class="mt-1 text-[13px] text-ink-muted">
              Одоогоор бэлэн байгаа ижил төрлийн бүтээгдэхүүнүүд.
            </p>
            <div class="mt-4 grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4">
              <For each={props.twins} keyed={(twin) => twin.id}>
                {(twin) => <ProductCard product={twin()} />}
              </For>
            </div>
          </section>
        </Show>

        <div class="mt-10 grid gap-5 lg:grid-cols-2">
          <ProductFacts product={props.product} />
          <Show when={props.product.label}>{(label) => <LabelSection label={label()} />}</Show>
        </div>

        <Show when={props.product.description}>
          {(description) => (
            <section class="mt-5 rounded-2xl border border-line bg-surface p-5">
              <h2 class="text-[15px] font-bold text-ink">Тайлбар</h2>
              <div class="mt-2.5 space-y-2 text-[14px] leading-relaxed text-ink-muted">
                <For each={description().split(/\n+/u)} keyed={false}>
                  {(paragraph) => <p>{paragraph()}</p>}
                </For>
              </div>
            </section>
          )}
        </Show>

        <Show when={!outOfStock() && props.twins.length > 0}>
          <section class="mt-10">
            <h2 class="text-[19px] font-bold tracking-tight text-ink">Төстэй бүтээгдэхүүн</h2>
            <div class="mt-4 grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4">
              <For each={props.twins} keyed={(twin) => twin.id}>
                {(twin) => <ProductCard product={twin()} />}
              </For>
            </div>
          </section>
        </Show>
      </main>

      <Footer config={props.storeConfig} />
      <CartDrawer config={props.storeConfig} />
    </div>
  );
}

export default function ProductDetailPage() {
  const params = useParams();

  const lookup = createMemo(() => {
    const slug = params.slug ?? "";

    return runEffect(ApiClient.use((api) => api.getStoreProduct({ slug })));
  });

  return (
    <Errored fallback={() => <Problem message="Бүтээгдэхүүн олдсонгүй." />}>
      <Loading fallback={<CatalogSkeleton />}>
        {Match.value(lookup()).pipe(
          Match.tag("Redirect", (r) => <RedirectToSlug targetSlug={r.targetSlug} />),
          Match.tag("Product", (data) => (
            <ProductDetailContent
              product={data.product}
              twins={data.twins}
              storeConfig={data.storeConfig}
            />
          )),
          Match.exhaustive,
        )}
      </Loading>
    </Errored>
  );
}
