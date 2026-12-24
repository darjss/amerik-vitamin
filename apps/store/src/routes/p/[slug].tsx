import type { StoreConfigView, StoreProductDetail } from "@amerik/contracts";
import type { RoutePreloadFuncArgs } from "@solidjs/router";
import { useNavigate, useParams } from "@solidjs/router";
import { dynamic, isServer } from "@solidjs/web";
import {
  action,
  createEffect,
  createOptimistic,
  createSignal,
  Errored,
  For,
  isHydrating,
  Loading,
  Show,
} from "solid-js";

import { digits, imageUrl, money } from "@amerik/sdk/format";

import { trackViewContent } from "../../components/Analytics";
import { LazyCartDrawer, SaveButton, useQuickAdd } from "../../components/CatalogFrameView";
import { Header } from "../../components/Header";
import { Problem } from "../../components/Problem";
import { StoreImage } from "../../components/StoreImage";
import { readProductFrame } from "../../frames/reads";
import { subscribeWaitlistAction } from "../../frames/store-actions";
import { toCartProductSeed, useCart } from "../../lib/cart";
import { bundleQuote, isValidPhone, productStockState } from "../../lib/store-format";
import { Button, ButtonLink } from "../../ui/Button";
import { Chip, Field, Input } from "../../ui/Form";
import { ProductLoader } from "../../ui/Loader";
import { Patch } from "../../ui/Patch";
import { PhotoPatch } from "../../ui/Photo";
import { Heading } from "../../ui/Text";

export const route = {
  preload: ({ params }: RoutePreloadFuncArgs) => readProductFrame(params.slug ?? ""),
};

const CARD_PHOTO_WIDTH = 480;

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
      <ButtonLink tone="ink" href={`/p/${props.targetSlug}`} class="mt-4">
        Үргэлжлүүлэх
      </ButtonLink>
    </div>
  );
}

function ProductGallery(props: { images: ReadonlyArray<string>; alt: string }) {
  const [selectedIndex, setSelectedIndex] = createSignal(0);

  const activeImage = () => props.images[selectedIndex()] ?? props.images[0];

  const arrivedByTap = !isServer && !isHydrating();

  const cardPhoto = () => {
    const src = activeImage();

    return arrivedByTap && src ? `url("${imageUrl(src, CARD_PHOTO_WIDTH)}")` : undefined;
  };

  return (
    <div class="min-w-0 lg:sticky lg:top-32 lg:self-start">
      <div class="gingham rounded-cloth p-4 shadow-lift">
        <PhotoPatch frame="gallery">
          <span
            class="block h-full bg-(image:--card-photo) bg-contain bg-center bg-no-repeat"
            style={{ "--card-photo": cardPhoto() }}
          >
            <StoreImage
              src={activeImage()}
              alt={props.alt}
              width={640}
              breakpoints={[360, 480, 640, 960]}
              sizes="(max-width: 768px) 92vw, 620px"
              priority
            />
          </span>
        </PhotoPatch>
      </div>

      <Show when={props.images.length > 1}>
        <div class="no-scrollbar mt-3 flex gap-2 overflow-x-auto p-1">
          <For each={props.images} keyed={false}>
            {(src, index) => (
              <Chip
                kind="photo"
                label={`Зураг ${index + 1}`}
                checked={selectedIndex() === index}
                onSelect={() => setSelectedIndex(index)}
              >
                <StoreImage src={src()} alt="" width={120} breakpoints={[88, 144]} sizes="44px" />
              </Chip>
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
            <Chip
              kind="stack"
              checked={props.selectedQty === qty()}
              disabled={qty() > maxStock()}
              onSelect={() => props.onSelect(qty())}
            >
              <b class="block text-md">{qty()} ш</b>
              <span class="block text-sm tabular-nums">{money(quote().total)}</span>
              <Show when={quote().discountPct > 0}>
                <span class="block text-xs text-accent">−{quote().discountPct}%</span>
              </Show>
            </Chip>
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
    <Patch>
      <Heading size="section">Ирэхээр нь мэдэгдэх үү?</Heading>
      <Show
        when={submittedPhone()}
        fallback={
          <>
            <Field label="Утсаа үлдээвэл бараа ирэхэд SMS явуулна." error={errorMsg()}>
              <div class="flex gap-2">
                <Input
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
                <Button disabled={busy()} onClick={() => submit(props.productId)} class="shrink-0">
                  {busy() ? "…" : "Илгээх"}
                </Button>
              </div>
            </Field>
          </>
        }
      >
        {(saved) => <p>Бүртгэлээ. Бараа ирэхэд {saved()} дугаар руу SMS явуулна.</p>}
      </Show>
    </Patch>
  );
}

function ProductBuyBox(props: { product: StoreProductDetail; config: StoreConfigView }) {
  const cart = useCart();
  const [selectedQty, setSelectedQty] = createSignal(1);

  createEffect(
    () => ({
      id: props.product.id,
      name: props.product.nameMn,
      price: props.product.price,
      slug: props.product.slug,
    }),
    (viewed) => {
      trackViewContent(viewed);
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
          <Button class="flex-1 max-md:hidden" onClick={add}>
            Сагсанд нэмэх, {money(quote().total)}
          </Button>
          <p class="flex items-center gap-1 text-base font-semibold">
            <SaveButton slug={props.product.slug} />
            Хадгалах
          </p>
        </div>
        <div class="fixed inset-x-0 bottom-0 z-25 flex items-center gap-3.5 bg-canvas px-4 pt-2.5 pb-safe shadow-bar md:hidden">
          <b class="text-lg font-black leading-tight tracking-tight tabular-nums">
            {money(quote().total)}
            <span class="block text-xs font-medium tracking-normal text-ink-muted">
              {selectedQty()} ш
            </span>
          </b>
          <Button class="flex-1" onClick={add}>
            Сагсанд нэмэх
          </Button>
        </div>
      </div>
    </Show>
  );
}

export default function ProductDetailPage() {
  const params = useParams();
  const quickAdd = useQuickAdd();

  const Frame = dynamic(() => readProductFrame(params.slug ?? ""));

  return (
    <div onClick={quickAdd}>
      <Errored fallback={() => <Problem message="Бараа олдсонгүй." />}>
        <Loading fallback={<ProductLoader />}>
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
