import { Day } from "@amerik/contracts";
import type {
  BatchProduct as Line,
  ProductId,
  ReceiveBatch,
  SetPrice,
  ShopProduct,
} from "@amerik/contracts";
import { useLocation, useParams, useSearchParams } from "@solidjs/router";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import {
  createMemo,
  createSignal,
  createStore,
  Errored,
  For,
  Loading,
  Show,
  untrack,
} from "solid-js";
import CheckIcon from "~icons/ph/check-bold";
import PackageIcon from "~icons/ph/package";
import PlusIcon from "~icons/ph/plus-bold";
import TagIcon from "~icons/ph/tag";

import { ApiClient, dayRange, dollars, money, runEffect } from "@amerik/sdk";
import type { Failure } from "@amerik/sdk";
import { buttonClasses, cx } from "@amerik/ui";

import { NavBar, Tab, Tabs } from "../../components/Bars";
import { Tile } from "../../components/Photos";
import { useIsOwner } from "../../components/Shell";
import { ListSkeleton } from "../../components/Skeletons";
import { Drawer, Failed, Meter, Pill, Problem, RowsOrEmpty, SaveButton } from "../../components/Ui";
import { Stepper } from "../../features/products/ProductsView";
import { createApiWrite } from "../../lib/writes";

type PricedLine = Line & { product: ShopProduct };

type ReceiveInput = Omit<ReceiveBatch, "batch" | "fxRate" | "shippingUsdCents">;

const keyOf = (line: Line) => line.product?.id ?? line.asin;

const roundToPriceStep = (value: number) => Math.round(value / 5000) * 5000;

const parsePositiveInt = (raw: string) => {
  const parsed = Number.parseInt(raw.trim(), 10);

  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
};

export default function BatchPage() {
  const params = useParams();
  const location = useLocation();
  const isOwner = useIsOwner();
  const [query] = useSearchParams<{ view?: string }>();
  const day = () => Schema.decodeUnknownSync(Day)(params.batch);

  const batch = createMemo(() =>
    runEffect(
      Schema.decodeUnknownEffect(Day)(params.batch).pipe(
        Effect.flatMap((known) => ApiClient.use((api) => api.getBatch({ batch: known }))),
      ),
    ),
  );

  const { send, busy, failed, setFailed } = createApiWrite({ source: batch });
  const [writing, setWriting] = createSignal<string>();
  const [pricing, setPricing] = createSignal(false);
  const [fxDraft, setFxDraft] = createSignal<string>();
  const [shippingDraft, setShippingDraft] = createSignal<string>();

  const fxInput = () => fxDraft() ?? (batch().fxRate === null ? "" : String(batch().fxRate));

  const shippingInput = () => {
    const saved = batch().shippingUsdCents;

    return shippingDraft() ?? (saved === null ? "" : String(saved / 100));
  };

  const parseFxRate = () => parsePositiveInt(fxInput());

  const parseShippingCents = () => {
    const raw = shippingInput().trim();
    const parsed = Number.parseFloat(raw);

    return raw.length > 0 && Number.isFinite(parsed) && parsed >= 0
      ? Math.round(parsed * 100)
      : undefined;
  };

  const done = () => query.view === "done";
  const lines = () => batch().products.filter((line) => line.expected > 0 !== done());
  const toCount = () => batch().products.filter((line) => line.expected > 0).length;
  const ordered = () => batch().products.reduce((sum, line) => sum + line.ordered, 0);
  const received = () => batch().products.reduce((sum, line) => sum + line.received, 0);

  const priced = () =>
    batch().products.flatMap((line) =>
      line.product === null ? [] : [{ ...line, product: line.product }],
    );

  const receive = (input: ReceiveInput) => {
    const payload = {
      ...input,
      batch: day(),
      fxRate: parseFxRate(),
      shippingUsdCents: parseShippingCents(),
    } satisfies ReceiveBatch;

    setWriting(input.productId);
    send((api) => api.receiveBatch(payload));
  };

  const closeLine = (productId: ProductId) => {
    setWriting(productId);
    send((api) => api.closeBatch({ productId, batch: day() }));
  };

  const setPrice = (change: SetPrice) => {
    setWriting(change.productId);
    send((api) => api.setPrice(change));
  };

  return (
    <div class="pb-16 lg:max-w-[780px]">
      <Errored fallback={(error) => <Problem error={error()} />}>
        <Loading fallback={<ListSkeleton />}>
          <NavBar back="/arrivals" backLabel="Ачаа" title={dayRange(batch().from, batch().to)} />
          <div class="enter space-y-3">
            <div class="card pad space-y-2.5">
              <div class="flex items-center gap-3">
                <div class="min-w-0 flex-1">
                  <b class="num block text-[26px] leading-tight font-bold">
                    {received()} / {ordered()} ш
                  </b>
                  <span class="num text-[13.5px] text-ink-2">
                    ирсэн · {batch().products.length} бараа
                  </span>
                </div>
                <Show when={isOwner()}>
                  <button
                    type="button"
                    disabled={priced().length === 0}
                    onClick={() => {
                      setFailed(undefined);
                      setPricing(true);
                    }}
                    class={buttonClasses({ size: "sm" })}
                  >
                    <TagIcon class="size-4" />
                    Бүх үнэ
                  </button>
                </Show>
              </div>
              <Meter done={received()} total={ordered()} />
              <Show when={isOwner()}>
                <div class="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                  <label class="field !h-9">
                    <span class="flex-none text-[12.5px] font-semibold text-ink-3">Ханш (₮/$)</span>
                    <input
                      type="number"
                      inputmode="numeric"
                      min={1}
                      placeholder="Жишээ: 3500"
                      value={fxInput()}
                      onInput={(event) => setFxDraft(event.currentTarget.value)}
                    />
                  </label>
                  <label class="field !h-9">
                    <span class="flex-none text-[12.5px] font-semibold text-ink-3">Тээвэр ($)</span>
                    <input
                      type="number"
                      inputmode="decimal"
                      step="0.01"
                      min={0}
                      placeholder="Жишээ: 12.50"
                      value={shippingInput()}
                      onInput={(event) => setShippingDraft(event.currentTarget.value)}
                    />
                  </label>
                </div>
              </Show>
            </div>

            <Tabs current={done() ? "done" : "todo"}>
              <Tab href={location.pathname} current={!done()} label="Тоолох" count={toCount()} />
              <Tab
                href={`${location.pathname}?view=done`}
                current={done()}
                label="Тоолсон"
                count={batch().products.length - toCount()}
              />
            </Tabs>

            <RowsOrEmpty
              items={lines()}
              keyOf={keyOf}
              empty={done() ? "Одоохондоо юу ч тоолоогүй" : "Бүгдийг тоолсон"}
            >
              {(line) => (
                <Row
                  line={line()}
                  isOwner={isOwner()}
                  busy={busy()}
                  failed={writing() === keyOf(line()) ? failed() : undefined}
                  onReceive={receive}
                  onClose={closeLine}
                  onPrice={setPrice}
                />
              )}
            </RowsOrEmpty>

            <PricesSheet
              open={pricing()}
              lines={priced()}
              busy={busy()}
              failed={failed()}
              onClose={() => setPricing(false)}
              onSave={(changes) =>
                send(
                  (api) =>
                    Effect.forEach(changes, (change) => api.setPrice(change), {
                      concurrency: 4,
                      discard: true,
                    }),
                  () => setPricing(false),
                )
              }
            />
          </div>
        </Loading>
      </Errored>
    </div>
  );
}

function Row(props: {
  line: Line;
  isOwner: boolean;
  busy: boolean;
  failed: Failure | undefined;
  onReceive: (input: ReceiveInput) => void;
  onClose: (productId: ProductId) => void;
  onPrice: (change: SetPrice) => void;
}) {
  const [count, setCount] = createSignal(() => props.line.expected);
  const [expiryDate, setExpiryDate] = createSignal(() => props.line.expiryDate ?? "");
  const [quarantined, setQuarantined] = createSignal(() => "");

  const [weight, setWeight] = createSignal(() =>
    props.line.weightGrams === null ? "" : String(props.line.weightGrams),
  );

  const [confirmingClose, setConfirmingClose] = createSignal(false);
  const open = () => props.line.expected > 0;
  const missing = () => props.line.ordered - props.line.received - props.line.expected;

  const steppedSuggestion = () =>
    props.line.suggestedPrice === null ? null : roundToPriceStep(props.line.suggestedPrice);

  const newPrice = () => {
    const price = steppedSuggestion();
    const product = props.line.product;

    return props.isOwner && product !== null && price !== null && price !== product.price
      ? { productId: product.id, price }
      : undefined;
  };

  return (
    <div class="grid gap-3 p-3.5">
      <div class="flex gap-3.5">
        <Show
          when={props.line.product}
          fallback={
            <span class="grid size-[72px] flex-none place-items-center rounded-[var(--radius)] bg-sunk text-ink-3">
              <PackageIcon class="size-7" />
            </span>
          }
        >
          {(product) => (
            <Tile
              product={product()}
              size={72}
              quantity={open() ? props.line.expected : undefined}
              ring="card"
              framed
              still
            />
          )}
        </Show>
        <div class="min-w-0 flex-1">
          <div class="clamp-2 text-[14.5px] font-semibold">
            {props.line.product?.nameMn ?? props.line.title}
          </div>
          <div class="num mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-ink-3">
            <span>
              {props.line.product === null
                ? `Дэлгүүрт байхгүй · ${props.line.expected} ш`
                : `${props.line.product.brand} · ${props.line.product.count} ш`}
            </span>
            <Show when={props.line.unitCostCents}>
              {(cents) => <span class="sep">Amazon {dollars(cents())}</span>}
            </Show>
            <Show when={props.line.weightGrams}>
              {(grams) => <span class="sep">{grams()} г</span>}
            </Show>
          </div>
          <div class="num mt-1 flex flex-wrap items-center gap-2 text-[12.5px]">
            <Show when={props.line.product}>
              {(product) => (
                <span class="text-ink-2">
                  Одоо <b class="font-semibold text-ink">{money(product().price)}</b>
                </span>
              )}
            </Show>
            <Show when={props.line.landedCostTugrik}>
              {(cost) => (
                <span class="text-ink-2">
                  Өртөг <b class="font-semibold text-ink">{money(cost())}</b>
                </span>
              )}
            </Show>
            <Show when={steppedSuggestion()}>
              {(suggested) => (
                <span class="text-ink-2">
                  Санал <b class="font-semibold text-ink">{money(suggested())}</b>
                </span>
              )}
            </Show>
            <Show when={newPrice()}>
              {(change) => (
                <button
                  type="button"
                  disabled={props.busy}
                  class="btn btn-line btn-sm num !h-7 !px-2.5 !text-[12px]"
                  onClick={() => props.onPrice(change())}
                >
                  Үнэ шинэчлэх
                </button>
              )}
            </Show>
          </div>
          <Show
            when={
              props.line.received > 0 ||
              missing() > 0 ||
              props.line.expiryDate !== null ||
              props.line.quarantinedQty > 0
            }
          >
            <div class="mt-1 flex flex-wrap items-center gap-1.5">
              <Show when={props.line.received > 0 || missing() > 0}>
                <Pill tone={missing() > 0 || open() ? "wait" : "ok"}>
                  <span class="num">
                    {props.line.received} / {props.line.ordered} ирсэн
                    {missing() > 0 ? ` · ${missing()} ирэхгүй` : ""}
                  </span>
                </Pill>
              </Show>
              <Show when={props.line.expiryDate}>
                {(value) => <Pill tone="neutral">Хүчинтэй: {value()}</Pill>}
              </Show>
              <Show when={props.line.quarantinedQty > 0}>
                <Pill tone="owe">
                  <span class="num">Карантин: {props.line.quarantinedQty} ш</span>
                </Pill>
              </Show>
            </div>
          </Show>
          <Show when={props.isOwner && open() && props.line.product === null}>
            <a
              href={`/products/new?url=${encodeURIComponent(`https://www.amazon.com/dp/${props.line.asin}`)}`}
              class={cx(buttonClasses({ variant: "primary", size: "sm" }), "mt-2")}
            >
              <PlusIcon class="size-4" />
              Бараа нэмэх
            </a>
          </Show>
        </div>
      </div>

      <Show when={props.isOwner && open() && props.line.product}>
        {(product) => (
          <div class="space-y-2.5">
            <Failed failure={props.failed} />
            <div class="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <label class="field !h-9">
                <span class="flex-none text-[12.5px] font-semibold text-ink-3">Хугацаа</span>
                <input
                  type="date"
                  value={expiryDate()}
                  onInput={(event) => setExpiryDate(event.currentTarget.value)}
                />
              </label>
              <label class="field !h-9">
                <span class="flex-none text-[12.5px] font-semibold text-ink-3">Карантин</span>
                <input
                  type="number"
                  inputmode="numeric"
                  min={0}
                  max={count()}
                  placeholder="0"
                  value={quarantined()}
                  onInput={(event) => setQuarantined(event.currentTarget.value)}
                />
              </label>
              <label class="field !h-9">
                <span class="flex-none text-[12.5px] font-semibold text-ink-3">Жин (г)</span>
                <input
                  type="number"
                  inputmode="numeric"
                  min={1}
                  placeholder="Жишээ: 350"
                  value={weight()}
                  onInput={(event) => setWeight(event.currentTarget.value)}
                />
              </label>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <div class="w-32 flex-none">
                <Stepper
                  value={count()}
                  onChange={setCount}
                  min={1}
                  size="sm"
                  label={`${product().nameMn} ирсэн тоо`}
                />
              </div>
              <Show
                when={confirmingClose()}
                fallback={
                  <button
                    type="button"
                    disabled={props.busy}
                    onClick={() => setConfirmingClose(true)}
                    class={cx(buttonClasses({ size: "sm" }), "ml-auto")}
                  >
                    Ирээгүй · хаах
                  </button>
                }
              >
                <div class="ml-auto flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={props.busy}
                    onClick={() => {
                      setConfirmingClose(false);
                      props.onClose(product().id);
                    }}
                    class={buttonClasses({ variant: "danger", size: "sm" })}
                  >
                    Тийм, хаах
                  </button>
                  <button
                    type="button"
                    disabled={props.busy}
                    onClick={() => setConfirmingClose(false)}
                    class={buttonClasses({ variant: "ghost", size: "sm" })}
                  >
                    Болих
                  </button>
                </div>
              </Show>
              <button
                type="button"
                disabled={props.busy || count() < 1}
                onClick={() =>
                  props.onReceive({
                    productId: product().id,
                    received: count(),
                    expiryDate: expiryDate().trim() || undefined,
                    quarantinedQty: parsePositiveInt(quarantined()),
                    weightGrams: parsePositiveInt(weight()),
                  })
                }
                class={buttonClasses({ variant: "primary", size: "sm" })}
              >
                <CheckIcon class="size-4" />
                Нөөцөд нэмэх
              </button>
            </div>
          </div>
        )}
      </Show>
    </div>
  );
}

function PricesSheet(props: {
  open: boolean;
  lines: ReadonlyArray<PricedLine>;
  busy: boolean;
  failed: Failure | undefined;
  onClose: () => void;
  onSave: (changes: ReadonlyArray<SetPrice>) => void;
}) {
  return (
    <Drawer
      open={props.open}
      title="Үнэ"
      prompt="Санал нь Amazon-ы үнээс бодсон. 5,000₮-өөр алхана."
      onClose={props.onClose}
    >
      <Show when={props.open}>
        <PriceList {...props} />
      </Show>
    </Drawer>
  );
}

function PriceList(props: {
  lines: ReadonlyArray<PricedLine>;
  busy: boolean;
  failed: Failure | undefined;
  onSave: (changes: ReadonlyArray<SetPrice>) => void;
}) {
  const [prices, setPrices] = createStore<Record<SetPrice["productId"], number>>(
    untrack(() =>
      Object.fromEntries(props.lines.map((line) => [line.product.id, line.product.price])),
    ),
  );

  const priceOf = (line: PricedLine) => prices[line.product.id] ?? line.product.price;

  const changes = () =>
    props.lines
      .filter((line) => priceOf(line) > 0 && priceOf(line) !== line.product.price)
      .map((line) => ({ productId: line.product.id, price: priceOf(line) }));

  const suggestions = () =>
    props.lines.filter(
      (line) =>
        line.suggestedPrice !== null && roundToPriceStep(line.suggestedPrice) !== priceOf(line),
    );

  return (
    <div class="space-y-3">
      <Show when={suggestions().length > 0}>
        <button
          type="button"
          onClick={() =>
            setPrices((draft) => {
              for (const line of suggestions()) {
                const _set =
                  line.suggestedPrice !== null
                    ? (draft[line.product.id] = roundToPriceStep(line.suggestedPrice))
                    : undefined;
              }
            })
          }
          class={buttonClasses({ wide: true })}
        >
          <CheckIcon class="size-4" />
          Бүх саналыг авах · {suggestions().length}
        </button>
      </Show>

      <div class="card divide max-h-[50dvh] overflow-y-auto">
        <For each={props.lines} keyed={(line) => line.product.id}>
          {(line) => (
            <div class="grid gap-2 p-3">
              <div class="flex items-center gap-3">
                <Tile product={line().product} size={52} still framed />
                <div class="min-w-0 flex-1">
                  <div class="truncate text-[14px] font-semibold">{line().product.nameMn}</div>
                  <div class="num text-[12.5px] text-ink-3">
                    Одоо {money(line().product.price)}
                    <Show when={line().suggestedPrice}>
                      {(suggested) => (
                        <>
                          {" · "}
                          <b class="font-semibold text-ink">
                            Санал {money(roundToPriceStep(suggested()))}
                          </b>
                        </>
                      )}
                    </Show>
                    <Show when={line().unitCostCents}>
                      {(cents) => <> · Amazon {dollars(cents())}</>}
                    </Show>
                  </div>
                </div>
              </div>
              <Stepper
                value={priceOf(line())}
                onChange={(price) =>
                  setPrices((draft) => {
                    draft[line().product.id] = price;
                  })
                }
                min={5000}
                price
                size="sm"
                label={`${line().product.nameMn} үнэ`}
              />
            </div>
          )}
        </For>
      </div>

      <SaveButton
        failed={props.failed}
        disabled={props.busy || changes().length === 0}
        onClick={() => props.onSave(changes())}
      >
        {changes().length === 0 ? "Үнэ өөрчлөөгүй" : `${changes().length} үнэ хадгалах`}
      </SaveButton>
    </div>
  );
}
