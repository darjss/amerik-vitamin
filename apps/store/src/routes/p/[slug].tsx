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
import { LazyCartDrawer, SaveButton, useQuickAdd } from "../../components/CatalogFrameView";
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
      <p class="text-ink-muted">Шинэ хаяг руу шилжүүлж байна…</p>
      <a href={`/p/${props.targetSlug}`} class="inkbtn mt-4">
        Үргэлжлүүлэх
      </a>
    </div>
  );
}

function ProductGallery(props: { images: ReadonlyArray<string>; alt: string }) {
  const [selectedIndex, setSelectedIndex] = createSignal(0);

  const activeImage = () => props.images[selectedIndex()] ?? props.images[0];

  return (
    <div class="min-w-0 lg:sticky lg:top-32 lg:self-start">
      <div class="gallery aspect-[5/4] w-full overflow-hidden rounded-[14px_18px_12px_19px] sm:aspect-[4/3] lg:aspect-square">
        <StoreImage
          src={activeImage()}
          alt={props.alt}
          width={640}
          breakpoints={[360, 480, 640, 960]}
          sizes="(max-width: 768px) 92vw, 620px"
          priority
          class="h-full w-full object-contain"
        />
      </div>

      <Show when={props.images.length > 1}>
        <div class="no-scrollbar mt-3 flex gap-2 overflow-x-auto p-1">
          <For each={props.images} keyed={false}>
            {(src, index) => (
              <button
                type="button"
                role="radio"
                class="chip h-18 w-18 shrink-0"
                aria-label={`Зураг ${index + 1}`}
                aria-checked={selectedIndex() === index ? "true" : "false"}
                onClick={() => {
                  setSelectedIndex(index);
                }}
              >
                <StoreImage
                  src={src()}
                  alt=""
                  width={120}
                  breakpoints={[120, 240]}
                  sizes="80px"
                  class="mul h-full w-full object-contain"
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
    <div class="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Хэдэн ширхэг авах вэ">
      <For each={BUNDLE_COUNTS} keyed={false}>
        {(qty) => {
          const quote = () => bundleQuote(props.product.price, qty(), props.config);

          return (
            <button
              type="button"
              role="radio"
              class="chip leading-tight disabled:opacity-40"
              aria-checked={props.selectedQty === qty() ? "true" : "false"}
              disabled={qty() > maxStock()}
              onClick={() => {
                props.onSelect(qty());
              }}
            >
              <b class="block text-[17px]">{qty()} ш</b>
              <span class="block text-[14px] tabular-nums">{money(quote().total)}</span>
              <Show when={quote().discountPct > 0}>
                <span class="block text-[13px] text-accent">−{quote().discountPct}%</span>
              </Show>
            </button>
          );
        }}
      </For>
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
      : setErrorMsg("8 оронтой утасны дугаараа бичнэ үү.");
  };

  return (
    <div class="patch field p-5">
      <h2 class="text-[19px] font-extrabold tracking-tight">Ирэхээр нь мэдэгдэх үү?</h2>
      <Show
        when={submittedPhone()}
        fallback={
          <>
            <p>Утсаа үлдээвэл бараа ирэхэд SMS явуулна.</p>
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
                class="min-w-0 flex-1"
              />
              <button
                type="button"
                disabled={busy()}
                onClick={() => submit(props.productId)}
                class="cloth shrink-0"
              >
                {busy() ? "…" : "Илгээх"}
              </button>
            </div>
            <Show when={errorMsg()}>{(message) => <p role="alert">{message()}</p>}</Show>
          </>
        }
      >
        {(saved) => <p>Бүртгэлээ. Бараа ирэхэд {saved()} дугаар руу SMS явуулна.</p>}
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

  const add = () => {
    cart.addItem(toCartProductSeed(props.product), selectedQty());
    cart.openCart();
  };

  return (
    <Show when={!outOfStock()} fallback={<RestockWaitlist productId={props.product.id} />}>
      <div class="space-y-3">
        <BundleSelector
          product={props.product}
          config={props.config}
          selectedQty={selectedQty()}
          onSelect={setSelectedQty}
        />
        <div class="flex items-center gap-2">
          <button type="button" class="cloth flex-1 max-[759px]:hidden" onClick={add}>
            Сагсанд нэмэх, {money(quote().total)}
          </button>
          <p class="flex items-center gap-1 text-[15px] font-semibold">
            <SaveButton slug={props.product.slug} />
            Хадгалах
          </p>
        </div>
        <div class="buybar">
          <b class="text-[19px] font-extrabold leading-tight tracking-tight tabular-nums">
            {money(quote().total)}
            <span class="block text-[13px] font-medium tracking-normal text-ink-muted">
              {selectedQty()} ш
            </span>
          </b>
          <button type="button" class="cloth" onClick={add}>
            Сагсанд нэмэх
          </button>
        </div>
      </div>
    </Show>
  );
}

export default function ProductDetailPage() {
  const params = useParams();
  const quickAdd = useQuickAdd();

  const Frame = dynamic(() => productDetailFrame(params.slug ?? ""));

  return (
    <div onClick={quickAdd}>
      <Errored fallback={() => <Problem message="Бараа олдсонгүй." />}>
        <Loading fallback={<CatalogSkeleton />}>
          <Frame
            header={() => <Header />}
            gallery={(slotProps) => (
              <ProductGallery images={slotProps.images} alt={slotProps.alt} />
            )}
            buyBox={(slotProps) => (
              <ProductBuyBox product={slotProps.product} config={slotProps.config} />
            )}
            save={(slotProps) => <SaveButton slug={slotProps.slug} />}
            cartDrawer={(slotProps) => <LazyCartDrawer config={slotProps.config} />}
            redirect={(slotProps) => <RedirectToSlug targetSlug={slotProps.targetSlug} />}
            notFound={() => <Problem message="Бараа олдсонгүй." />}
          />
        </Loading>
      </Errored>
    </div>
  );
}
