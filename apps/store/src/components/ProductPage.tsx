import type { StoreConfigView, StoreProductDetail } from "@amerik/contracts";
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
  onSettled,
  Show,
} from "solid-js";

import { clock } from "@amerik/sdk/clock";
import { digits, imageUrl, money } from "@amerik/sdk/format";

import { trackViewContent } from "./Analytics";
import { Art } from "./Art";
import { prefetchCartDrawer } from "./BagButton";
import { LazyCartDrawer, useQuickAdd, warmCartIfAdder } from "./CatalogFrameView";
import { Header } from "./Header";
import { recover } from "./Crash";
import { LoadProblem, Problem } from "./Problem";
import { SeoHead } from "./SeoHead";
import { StoreImage } from "./StoreImage";
import { forgetFrames, readProductFrame } from "../frames/reads";
import { subscribeWaitlistAction } from "../frames/store-actions";
import {
  PRODUCT_GALLERY_BREAKPOINTS,
  PRODUCT_GALLERY_SIZES,
  PRODUCT_GALLERY_WIDTH,
} from "../lib/seo";
import { bundleQuote } from "../lib/bundle-price";
import { toCartProductSeed, useCart } from "../lib/cart";
import {
  formatCutoffTime,
  isValidPhone,
  leavesToday,
  productStockState,
  stockLabel,
} from "../lib/store-format";
import { Button, ButtonLink } from "../ui/Button";
import { Chip, Field, Input } from "../ui/Form";
import { replyOrOffline } from "../lib/store-failure";
import { Patch } from "../ui/Patch";
import { PhotoPatch } from "../ui/Photo";
import { Heading } from "../ui/Text";

const CARD_PHOTO_WIDTH = 360;

const GALLERY_WARM_DELAY_MS = 2000;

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
  const [galleryReady, setGalleryReady] = createSignal(false);
  let track: HTMLDivElement | undefined;

  onSettled(() => {
    let timer: number | undefined;

    const schedule = () => {
      timer = window.setTimeout(() => setGalleryReady(true), GALLERY_WARM_DELAY_MS);
    };

    const _wait =
      document.readyState === "complete"
        ? schedule()
        : window.addEventListener("load", schedule, { once: true });

    return () => {
      window.removeEventListener("load", schedule);
      window.clearTimeout(timer);
    };
  });

  const photos = () => (props.images.length > 0 ? props.images : [undefined]);

  const arrivedByTap = !isServer && !isHydrating();

  const cardPhoto = (src: string | undefined, index: number) =>
    arrivedByTap && src && index === 0 ? `url("${imageUrl(src, CARD_PHOTO_WIDTH)}")` : undefined;

  const activate = () => setGalleryReady(true);

  const show = (index: number) => {
    activate();
    track?.scrollTo({ left: index * track.clientWidth });
  };

  return (
    <div class="min-w-0 lg:sticky lg:top-20 lg:self-start">
      <div class="gingham relative rounded-cloth p-3 shadow-lift">
        <PhotoPatch frame="gallery">
          <div
            ref={track}
            class="no-scrollbar flex h-[max(160px,calc(60svh-234px))] snap-x snap-mandatory overflow-x-auto md:h-full"
            onPointerDown={activate}
            onTouchStart={activate}
            onScroll={(event) => {
              setSelectedIndex(
                Math.round(event.currentTarget.scrollLeft / event.currentTarget.clientWidth),
              );
              const _warmed = event.currentTarget.scrollLeft > 0 ? activate() : undefined;
            }}
          >
            <For each={photos()} keyed={false}>
              {(src, index) => (
                <span
                  class="block w-full flex-none snap-center bg-(image:--card-photo) bg-contain bg-center bg-no-repeat"
                  style={{ "--card-photo": cardPhoto(src(), index) }}
                >
                  <Show
                    when={index === 0 || galleryReady()}
                    fallback={<span class="block h-full w-full" aria-hidden="true" />}
                  >
                    <StoreImage
                      src={src()}
                      alt={props.alt}
                      width={PRODUCT_GALLERY_WIDTH}
                      breakpoints={PRODUCT_GALLERY_BREAKPOINTS}
                      sizes={PRODUCT_GALLERY_SIZES}
                      priority={index === 0}
                    />
                  </Show>
                </span>
              )}
            </For>
          </div>
        </PhotoPatch>
        <Show when={props.images.length > 1}>
          <span class="absolute right-3.5 bottom-2 z-2 -rotate-2 bg-surface px-2 py-0.5 text-xs font-semibold shadow-lift md:hidden">
            {selectedIndex() + 1} / {props.images.length}
          </span>
        </Show>
      </div>

      <Show when={props.images.length > 1}>
        <div class="no-scrollbar mt-3 flex gap-2 overflow-x-auto p-1 max-md:hidden">
          <For each={props.images} keyed={false}>
            {(src, index) => (
              <Chip
                kind="photo"
                label={`Зураг ${index + 1}`}
                checked={selectedIndex() === index}
                onSelect={() => show(index)}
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
    const result = await replyOrOffline(subscribeWaitlistAction({ productId, phone }));
    yield;

    const _handled = result.ok ? setSubmittedPhone(phone) : setErrorMsg(result.failure.text);
  });

  const submit = (productId: StoreProductDetail["id"]) => {
    const clean = digits(phoneInput());

    return isValidPhone(clean)
      ? void submitAction(productId, clean)
      : setErrorMsg("8 оронтой утасны дугаараа бичнэ үү.");
  };

  return (
    <Patch>
      <Heading size="section" class="mb-2">
        Энэ барааг хүлээх үү?
      </Heading>
      <Show
        when={submittedPhone()}
        fallback={
          <Field label="Утсаа үлдээгээрэй. Дахин ирвэл танд мэдэгдье." error={errorMsg()}>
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
        }
      >
        {(saved) => <p>Бүртгэлээ. Дахин ирвэл {saved()} дугаарт мэдэгдье.</p>}
      </Show>
    </Patch>
  );
}

function StockLine(props: { stock: number | null; config: StoreConfigView }) {
  const [now, setNow] = createSignal<string>();

  onSettled(() => {
    const readClock = () => setNow(clock.format());
    const everyMinute = setInterval(readClock, 60_000);

    readClock();
    document.addEventListener("visibilitychange", readClock);

    return () => {
      clearInterval(everyMinute);
      document.removeEventListener("visibilitychange", readClock);
    };
  });

  const leaves = () => {
    const time = now();

    return time === undefined || leavesToday(props.config, time)
      ? `${formatCutoffTime(props.config)}-аас өмнө төлбөл өнөөдөр гарна`
      : "Одоо төлбөл маргааш гарна";
  };

  return (
    <p class="stitched flex items-center gap-3 rounded-cloth bg-sky-soft px-4 py-2.5 text-base leading-snug outline-ink/25">
      <Art name="walker" width={220} height={273} class="h-11 w-auto" eager />
      <span>
        <b>
          {productStockState(props.stock) === "low"
            ? `${stockLabel(props.stock)}.`
            : "Бэлэн байна."}
        </b>{" "}
        {leaves()}
      </span>
    </p>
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
    trackViewContent,
  );

  const outOfStock = () => productStockState(props.product.stock) === "out";
  const quote = () => bundleQuote(props.product.price, selectedQty(), props.config);

  const add = () => {
    cart.addItem(toCartProductSeed(props.product), selectedQty());
    cart.openCart();
  };

  onSettled(() => {
    const id = window.setTimeout(prefetchCartDrawer, 250);

    return () => window.clearTimeout(id);
  });

  return (
    <Show when={!outOfStock()} fallback={<RestockWaitlist productId={props.product.id} />}>
      <div class="space-y-3">
        <StockLine stock={props.product.stock} config={props.config} />
        <BundleSelector
          product={props.product}
          config={props.config}
          selectedQty={selectedQty()}
          onSelect={setSelectedQty}
        />
        <Button
          class="w-full max-md:hidden"
          onPointerEnter={prefetchCartDrawer}
          onTouchStart={prefetchCartDrawer}
          onClick={add}
        >
          Сагсанд нэмэх, {money(quote().total)}
        </Button>
        <div
          data-page-bar=""
          class="fixed inset-x-0 bottom-0 z-25 flex items-center gap-3.5 bg-canvas px-4 pt-2.5 pb-safe shadow-bar md:hidden"
        >
          <b class="text-lg font-black leading-tight tracking-tight tabular-nums">
            {money(quote().total)}
            <span class="block text-xs font-medium tracking-normal text-ink-muted">
              {selectedQty()} ш
            </span>
          </b>
          <Button
            class="flex-1"
            onPointerEnter={prefetchCartDrawer}
            onTouchStart={prefetchCartDrawer}
            onClick={add}
          >
            Сагсанд нэмэх
          </Button>
        </div>
      </div>
    </Show>
  );
}

export function ProductPage() {
  const params = useParams();
  const quickAdd = useQuickAdd();

  const Frame = dynamic(() => readProductFrame(params.slug ?? ""));

  return (
    <div onPointerOver={warmCartIfAdder} onTouchStart={warmCartIfAdder} onClick={quickAdd}>
      <Errored fallback={(_error, retry) => <LoadProblem retry={() => recover(retry)} />}>
        <Frame
          head={SeoHead}
          header={() => <Header />}
          gallery={(slotProps) => <ProductGallery images={slotProps.images} alt={slotProps.alt} />}
          buyBox={(slotProps) => (
            <ProductBuyBox product={slotProps.product} config={slotProps.config} />
          )}
          cartDrawer={(slotProps) => <LazyCartDrawer config={slotProps.config} />}
          redirect={(slotProps) => <RedirectToSlug targetSlug={slotProps.targetSlug} />}
          notFound={() => <Problem message="Бараа олдсонгүй." />}
          failed={() => {
            forgetFrames();

            return <LoadProblem retry={() => recover(() => undefined)} />;
          }}
        />
      </Errored>
    </div>
  );
}
