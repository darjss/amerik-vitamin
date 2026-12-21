import { Day } from "@amerik/contracts";
import type { BatchProduct, ProductId, ShopProduct } from "@amerik/contracts";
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
import XIcon from "~icons/ph/x-bold";

import { ApiClient } from "../../api/client";
import { createWrite, runEffect } from "../../api/solid-effect";
import { NavBar, Tab, Tabs } from "../../bars";
import { dayRange, dollars, money } from "../../format";
import { Tile } from "../../photos";
import { Stepper } from "../../products";
import { ListSkeleton } from "../../skeletons";
import { button, cx } from "../../styles";
import { EmptyState, Failed, SaveButton, Sheet, Problem } from "../../ui";

type Line = BatchProduct;

type PricedLine = Line & { product: ShopProduct };

const keyOf = (line: Line) => line.product?.id ?? line.asin;

export default function BatchPage() {
  const params = useParams();
  const location = useLocation();
  const [query] = useSearchParams<{ view?: string }>();
  const day = () => Schema.decodeUnknownSync(Day)(params.batch);

  const batch = createMemo(() => {
    const from = day();

    return runEffect(ApiClient.use((api) => api.getBatch({ batch: from })));
  });

  const { write, busy, failed, setFailed } = createWrite({ source: batch });
  const [writing, setWriting] = createSignal<string>();
  const [closing, setClosing] = createSignal<PricedLine>();
  const [pricing, setPricing] = createSignal(false);

  const done = () => query.view === "done";
  const lines = () => batch().products.filter((line) => line.expected > 0 !== done());
  const toCount = () => batch().products.filter((line) => line.expected > 0).length;
  const ordered = () => batch().products.reduce((sum, line) => sum + line.ordered, 0);
  const received = () => batch().products.reduce((sum, line) => sum + line.received, 0);

  const priced = () =>
    batch().products.flatMap((line) =>
      line.product === null ? [] : [{ ...line, product: line.product }],
    );

  const receive = (line: PricedLine, count: number) => {
    setWriting(keyOf(line));

    void write(
      ApiClient.use((api) =>
        api.receiveBatch({ productId: line.product.id, batch: day(), received: count }),
      ),
      () => undefined,
    );
  };

  return (
    <div class="pb-16 lg:max-w-[760px]">
      <Errored fallback={(error) => <Problem error={error()} />}>
        <Loading fallback={<ListSkeleton />}>
          <NavBar back="/arrivals" backLabel="Ачаа" title={dayRange(batch().from, batch().to)} />
          <div class="enter space-y-3">
            <div class="flex items-center gap-3 pt-1">
              <div class="flex-1">
                <b class="num block text-[26px] leading-tight font-bold">
                  {received()} / {ordered()} ш
                </b>
                <span class="text-[13.5px] text-ink-2">
                  ирсэн · {batch().products.length} бараа
                </span>
              </div>
              <button
                type="button"
                disabled={priced().length === 0}
                onClick={() => {
                  setFailed(undefined);
                  setPricing(true);
                }}
                class={button({ size: "sm" })}
              >
                <TagIcon class="size-4" />
                Үнэ
              </button>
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

            <Show
              when={lines().length > 0}
              fallback={
                <div class="card">
                  <EmptyState title={done() ? "Одоохондоо юу ч тоолоогүй" : "Бүгдийг тоолсон"} />
                </div>
              }
            >
              <div class="card divide overflow-hidden">
                <For each={lines()} keyed={keyOf}>
                  {(line) => (
                    <Row
                      line={line()}
                      busy={busy()}
                      failed={writing() === keyOf(line()) ? failed() : undefined}
                      onReceive={(count) => {
                        const current = line();

                        return current.product === null
                          ? undefined
                          : receive({ ...current, product: current.product }, count);
                      }}
                      onClose={() => {
                        const current = line();

                        return current.product === null
                          ? undefined
                          : (setFailed(undefined),
                            setClosing({ ...current, product: current.product }));
                      }}
                    />
                  )}
                </For>
              </div>
            </Show>

            <Sheet
              open={closing() !== undefined}
              title={closing()?.product.nameMn ?? ""}
              prompt={`Үлдсэн ${closing()?.expected ?? 0} ш ирэхгүй гэж тэмдэглэнэ.`}
              onClose={() => setClosing(undefined)}
            >
              <Failed text={failed()} />
              <button
                type="button"
                disabled={busy()}
                onClick={() => {
                  const line = closing();

                  return line === undefined
                    ? undefined
                    : void write(
                        ApiClient.use((api) =>
                          api.closeBatch({ productId: line.product.id, batch: day() }),
                        ),
                        () => setClosing(undefined),
                      );
                }}
                class={cx(button({ tone: "bad", wide: true }))}
              >
                <XIcon class="size-4" />
                Ирэхгүй гэж хаах
              </button>
            </Sheet>

            <PricesSheet
              open={pricing()}
              lines={priced()}
              busy={busy()}
              failed={failed()}
              onClose={() => setPricing(false)}
              onSave={(changes) =>
                void write(
                  ApiClient.use((api) =>
                    Effect.forEach(changes, (change) => api.setPrice(change), {
                      concurrency: 4,
                      discard: true,
                    }),
                  ),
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
  busy: boolean;
  failed: string | undefined;
  onReceive: (count: number) => void;
  onClose: () => void;
}) {
  const [count, setCount] = createSignal(() => props.line.expected);
  const open = () => props.line.expected > 0;
  const missing = () => props.line.ordered - props.line.received - props.line.expected;

  return (
    <div class="grid gap-2.5 p-3.5">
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
          <div class="mt-0.5 truncate text-[12.5px] text-ink-3">
            {props.line.product === null
              ? `Дэлгүүрт байхгүй · ${props.line.expected} ш`
              : `${props.line.product.brand} · ${props.line.product.count} ш`}
          </div>
          <Show when={props.line.received > 0 || missing() > 0}>
            <div
              class={cx(
                "num mt-0.5 text-[12.5px] font-semibold",
                missing() > 0 || open() ? "text-warn" : "text-ok",
              )}
            >
              {props.line.received} / {props.line.ordered} ирсэн
              {missing() > 0 ? ` · ${missing()} ирэхгүй` : ""}
            </div>
          </Show>
          <Show when={open() && props.line.product === null}>
            <a
              href={`/products/new?url=${encodeURIComponent(`https://www.amazon.com/dp/${props.line.asin}`)}`}
              class={cx(button({ tone: "primary", size: "sm" }), "mt-2")}
            >
              <PlusIcon class="size-4" />
              Бараа нэмэх
            </a>
          </Show>
        </div>
      </div>

      <Show when={open() && props.line.product !== null}>
        <div>
          <Failed text={props.failed} />
          <div class="flex items-center gap-2">
            <div class="w-32 flex-none">
              <Stepper
                value={count()}
                onChange={setCount}
                min={1}
                size="sm"
                label={`${props.line.product?.nameMn ?? ""} ирсэн тоо`}
              />
            </div>
            <button
              type="button"
              disabled={props.busy}
              onClick={() => props.onClose()}
              class={cx(button({ size: "sm" }), "ml-auto")}
            >
              Хаах
            </button>
            <button
              type="button"
              disabled={props.busy || count() < 1}
              onClick={() => props.onReceive(count())}
              class={button({ tone: "primary", size: "sm" })}
            >
              <CheckIcon class="size-4" />
              {count() === props.line.expected ? "Бүгд ирсэн" : `${count()} ирсэн`}
            </button>
          </div>
        </div>
      </Show>
    </div>
  );
}

function PricesSheet(props: {
  open: boolean;
  lines: ReadonlyArray<PricedLine>;
  busy: boolean;
  failed: string | undefined;
  onClose: () => void;
  onSave: (changes: ReadonlyArray<{ productId: ProductId; price: number }>) => void;
}) {
  return (
    <Sheet
      open={props.open}
      title="Үнэ"
      prompt="Санал нь Amazon-ы үнээс бодсон. 5,000₮-өөр алхана."
      onClose={props.onClose}
    >
      <Show when={props.open}>
        <PriceList {...props} />
      </Show>
    </Sheet>
  );
}

function PriceList(props: {
  lines: ReadonlyArray<PricedLine>;
  busy: boolean;
  failed: string | undefined;
  onSave: (changes: ReadonlyArray<{ productId: ProductId; price: number }>) => void;
}) {
  const [prices, setPrices] = createStore<Record<ProductId, number>>(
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
      (line) => line.suggestedPrice !== null && line.suggestedPrice !== priceOf(line),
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
                    ? (draft[line.product.id] = line.suggestedPrice)
                    : undefined;
              }
            })
          }
          class={button({ wide: true })}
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
                          <b class="font-semibold text-ink">Санал {money(suggested())}</b>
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
