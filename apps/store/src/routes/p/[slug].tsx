import type { StoreConfigView, StoreProductDetail } from "@amerik/contracts";
import { useNavigate, useParams } from "@solidjs/router";
import { dynamic } from "@solidjs/web";
import {
  action,
  createEffect,
  createOptimistic,
  createSignal,
  Errored,
  For,
  Loading,
  Show,
} from "solid-js";

import { digits, money } from "@amerik/sdk/format";

import { trackViewContent } from "../../components/Analytics";
import { AddToCartButton, LazyCartDrawer } from "../../components/CatalogFrameView";
import { Header } from "../../components/Header";
import { CatalogSkeleton, Problem } from "../../components/Problem";
import { StoreImage } from "../../components/StoreImage";
import { productDetailFrame } from "../../frames/product-detail-frame";
import { subscribeWaitlistAction } from "../../frames/store-actions";
import { toCartProductSeed, useCart } from "../../lib/cart";
import { bundleQuote, isValidPhone, productStockState } from "../../lib/store-format";

const BUNDLE_COUNTS = [1, 2, 3] as const;

function RedirectToSlug(props: { targetSlug: string }) {
  const navigate = useNavigate();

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

const HERO_BREAKPOINTS = [360, 480, 640, 960] as const;

const HERO_SIZES = "(max-width: 768px) 92vw, 520px";

const THUMB_BREAKPOINTS = [120, 240] as const;

const THUMB_SIZES = "80px";

function ProductGallery(props: { images: ReadonlyArray<string>; alt: string; nameMn: string }) {
  const [selectedIndex, setSelectedIndex] = createSignal(0);

  const activeImage = () => props.images[selectedIndex()] ?? props.images[0];

  return (
    <div class="flex flex-col gap-3">
      <div class="aspect-square w-full overflow-hidden rounded-3xl border border-line bg-surface p-6 sm:p-10">
        <StoreImage
          src={activeImage()}
          alt={props.alt}
          width={640}
          breakpoints={HERO_BREAKPOINTS}
          sizes={HERO_SIZES}
          priority={selectedIndex() === 0}
          eager
        />
      </div>

      <Show when={props.images.length > 1}>
        <div class="no-scrollbar flex gap-2 overflow-x-auto pb-1">
          <For each={props.images} keyed={false}>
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
                <StoreImage
                  src={src()}
                  alt={`${props.nameMn} ${index + 1}`}
                  width={120}
                  breakpoints={THUMB_BREAKPOINTS}
                  sizes={THUMB_SIZES}
                />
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
      <div class="grid gap-2" role="radiogroup" aria-label="Багц сонгох">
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
  const [errorMsg, setErrorMsg] = createSignal<string>();
  const [busy, setBusy] = createOptimistic(false);

  const submitAction = action(async function* submitWaitlist(
    productId: StoreProductDetail["id"],
    phone: string,
  ) {
    setBusy(true);
    setErrorMsg(undefined);
    const result = await subscribeWaitlistAction({ productId, phone });
    yield;

    const _handled = result.ok ? setSubmittedPhone(phone) : setErrorMsg(result.message);
  });

  const submit = (productId: StoreProductDetail["id"]) => {
    const clean = digits(phoneInput());

    return isValidPhone(clean)
      ? void submitAction(productId, clean)
      : setErrorMsg("8 оронтой утасны дугаар оруулна уу (6, 7, 8, 9-өөр эхэлнэ).");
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
                  setPhoneInput(digits(event.currentTarget.value));
                  setErrorMsg(undefined);
                }}
                placeholder="99112233"
                aria-label="Утасны дугаар"
                class="h-11 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3.5 text-[16px] tabular-nums text-ink focus:border-ink/40 focus:outline-none"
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
            <Show when={errorMsg()}>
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

function ProductBuyBox(props: { product: StoreProductDetail; config: StoreConfigView }) {
  const cart = useCart();
  const [selectedQty, setSelectedQty] = createSignal(1);

  createEffect(
    () => props.product.id,
    () => {
      trackViewContent({
        id: props.product.id,
        name: props.product.nameMn,
        price: props.product.price,
        slug: props.product.slug,
      });
    },
  );

  const outOfStock = () => productStockState(props.product.stock) === "out";
  const quote = () => bundleQuote(props.product.price, selectedQty(), props.config);

  return (
    <Show when={!outOfStock()} fallback={<RestockWaitlist productId={props.product.id} />}>
      <div class="flex flex-col gap-4">
        <BundleSelector
          product={props.product}
          config={props.config}
          selectedQty={selectedQty()}
          onSelect={setSelectedQty}
        />

        <button
          type="button"
          onClick={() => {
            cart.addItem(toCartProductSeed(props.product), selectedQty());
            cart.openCart();
          }}
          class="flex h-13 w-full items-center justify-center rounded-2xl bg-ink px-5 text-[15px] font-semibold text-surface transition hover:bg-ink/90 active:scale-[0.99]"
        >
          Сагсанд нэмэх · {money(quote().total)}
        </button>

        <p class="text-center text-[12.5px] text-ink-muted tabular-nums">
          Хүргэлт {money(props.config.deliveryFee)} (УБ болон орон нутаг)
        </p>
      </div>
    </Show>
  );
}

export default function ProductDetailPage() {
  const params = useParams();

  const Frame = dynamic(() => productDetailFrame(params.slug ?? ""));

  return (
    <Errored fallback={() => <Problem message="Бүтээгдэхүүн олдсонгүй." />}>
      <Loading fallback={<CatalogSkeleton />}>
        <Frame
          header={(slotProps) => (
            <Header config={slotProps.config} beforeCutoff={slotProps.beforeCutoff} />
          )}
          gallery={(slotProps) => (
            <ProductGallery
              images={slotProps.images}
              alt={slotProps.alt}
              nameMn={slotProps.nameMn}
            />
          )}
          buyBox={(slotProps) => (
            <ProductBuyBox product={slotProps.product} config={slotProps.config} />
          )}
          cardAction={(slotProps) => <AddToCartButton product={slotProps.product} />}
          cartDrawer={(slotProps) => <LazyCartDrawer config={slotProps.config} />}
          redirect={(slotProps) => <RedirectToSlug targetSlug={slotProps.targetSlug} />}
          notFound={() => <Problem message="Бүтээгдэхүүн олдсонгүй." />}
        />
      </Loading>
    </Errored>
  );
}
