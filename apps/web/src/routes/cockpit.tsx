import { LOW_STOCK } from "@amerik/contracts";
import type { ProductRow } from "@amerik/contracts";
import type { JSX } from "@solidjs/web";
import { createMemo, For, Show } from "solid-js";
import type { Accessor } from "solid-js";
import BankIcon from "~icons/ph/bank-bold";
import CaretRightIcon from "~icons/ph/caret-right-bold";
import ChartLineUpIcon from "~icons/ph/chart-line-up-bold";
import CheckCircleIcon from "~icons/ph/check-circle-bold";
import PackageIcon from "~icons/ph/package-bold";
import TruckIcon from "~icons/ph/truck-bold";
import WarningIcon from "~icons/ph/warning-circle-fill";

import { ApiClient, dayRange, money, runEffect } from "@amerik/sdk";
import { cx } from "@amerik/ui";

import { Tile } from "../components/Photos";
import { PageHead } from "../components/Shell";
import { HomeSkeleton } from "../components/Skeletons";
import { Loaded, Meter, Pill } from "../components/Ui";
import type { Icon } from "../components/Ui";
import { marginLabel } from "../features/products/ProductsView";

const runwayDays = (stock: number, sold30: number) =>
  sold30 <= 0 ? null : Math.max(0, Math.round((stock / sold30) * 30));

export default function CockpitPage() {
  const home = createMemo(() => runEffect(ApiClient.use((api) => api.home())));
  const counts = createMemo(() => runEffect(ApiClient.use((api) => api.orderCounts())));

  const khanCredits = createMemo(() =>
    runEffect(ApiClient.use((api) => api.listUnmatchedKhanCredits())),
  );

  const products = createMemo(() => runEffect(ApiClient.use((api) => api.listProducts())));
  const queue = createMemo(() => runEffect(ApiClient.use((api) => api.listPackingQueue())));
  const batches = createMemo(() => runEffect(ApiClient.use((api) => api.listBatches())));

  const activeProducts = createMemo(() =>
    products().filter((product) => product.archivedAt === null),
  );

  const costedProducts = createMemo(() =>
    activeProducts().filter((product) => product.cost !== null && product.price > 0),
  );

  const avgMarginPct = createMemo(() => {
    const costed = costedProducts();

    return costed.length === 0
      ? null
      : Math.round(
          costed.reduce(
            (sum, product) => sum + ((product.price - (product.cost ?? 0)) / product.price) * 100,
            0,
          ) / costed.length,
        );
  });

  const shortageLines = createMemo(() =>
    queue().orders.flatMap((order) =>
      order.lines
        .filter((line) => (line.tick?.shortageQty ?? 0) > 0)
        .map((line) => ({
          orderId: order.id,
          number: order.number,
          productId: line.productId,
          name: line.nameMn || line.name,
          shortageQty: line.tick?.shortageQty ?? 0,
        })),
    ),
  );

  const legacyBlockedOrders = createMemo(() =>
    queue().orders.filter((order) => order.unresolvedLegacyLines.length > 0),
  );

  const negativeStockProducts = createMemo(() =>
    activeProducts()
      .filter((product) => product.stock !== null && product.stock < 0)
      .sort((a, b) => (a.stock ?? 0) - (b.stock ?? 0)),
  );

  const hasExceptions = () =>
    khanCredits().length > 0 ||
    shortageLines().length > 0 ||
    legacyBlockedOrders().length > 0 ||
    negativeStockProducts().length > 0;

  const fastMovers = createMemo(() =>
    activeProducts()
      .filter((product) => product.sold30 > 0)
      .sort((a, b) => b.sold30 - a.sold30)
      .slice(0, 6),
  );

  const lowRunway = createMemo(() =>
    activeProducts()
      .filter(
        (product) => product.stock !== null && product.stock <= LOW_STOCK && product.sold30 > 0,
      )
      .sort(
        (a, b) =>
          (runwayDays(a.stock ?? 0, a.sold30) ?? 0) - (runwayDays(b.stock ?? 0, b.sold30) ?? 0),
      )
      .slice(0, 6),
  );

  const openBatches = createMemo(() => batches().filter((batch) => batch.open > 0));

  return (
    <div>
      <PageHead
        title="Кокпит"
        sub="Онцгой тохиолдол, мөнгө ба эргэцийн тойм"
        action={
          <a href="/count" class="btn btn-quiet btn-sm">
            Тооллого
          </a>
        }
      />

      <Loaded skeleton={<HomeSkeleton />} class="grid gap-4 lg:max-w-[1160px] lg:gap-5">
        <section class="card overflow-hidden" aria-label="Анхаарах зүйлс">
          <div class="px-pad flex items-center gap-2 pt-[var(--pad)] pb-2.5">
            <Show when={hasExceptions()} fallback={<CheckCircleIcon class="size-[18px] text-ok" />}>
              <WarningIcon class="size-[18px] text-bad" />
            </Show>
            <h2 class="h-sec flex-1">Эхэлж шийдэх асуудлууд</h2>
            <Show when={!hasExceptions()}>
              <Pill tone="ok">Цэвэр</Pill>
            </Show>
          </div>

          <Show
            when={hasExceptions()}
            fallback={
              <p class="hair-t px-pad py-3.5 text-[14px] text-ink-2">
                Холбогдоогүй SMS, дутагдсан сав, шийдэгдээгүй хуучин мөр болон хасах үлдэгдэл алга.
              </p>
            }
          >
            <div class="divide hair-t">
              <Show when={khanCredits().length > 0}>
                <Exception
                  href="/orders?view=khan"
                  tone="wait"
                  icon={BankIcon}
                  title={`${khanCredits().length} холбогдоогүй Хаан 7435 SMS`}
                  note="Захиалгатай холбож савлах дараалал руу оруулна уу"
                  badge="Шалгах"
                />
              </Show>

              <For each={shortageLines()} keyed={(item) => `${item.orderId}-${item.productId}`}>
                {(item) => (
                  <Exception
                    href={`/orders/${item().orderId}`}
                    icon={PackageIcon}
                    title={`#${item().number} · ${item().name}`}
                    note={`Тавиур дээр ${item().shortageQty} ш дутуу тэмдэглэсэн`}
                    badge="Дутуу"
                  />
                )}
              </For>

              <For each={legacyBlockedOrders()} keyed={(order) => order.id}>
                {(order) => (
                  <Exception
                    href={`/orders/${order().id}`}
                    icon={WarningIcon}
                    title={`#${order().number} · Шийдэгдээгүй хуучин мөр`}
                    note={`${order().unresolvedLegacyLines.length} мөр холбогдоогүй тул савлах түгжигдсэн`}
                    badge="Блок"
                  />
                )}
              </For>

              <For each={negativeStockProducts()} keyed={(product) => product.id}>
                {(product) => (
                  <Exception
                    href={`/products/${product().id}`}
                    product={product()}
                    title={product().nameMn}
                    note="Хэт зарагдсан / хасах үлдэгдэл"
                    badge={`${product().stock} ш`}
                  />
                )}
              </For>
            </div>
          </Show>
        </section>

        <section class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Мөнгө ба ашиг">
          <Figure
            label="Өнөөдөр орсон"
            value={money(home().paidToday)}
            tone="text-ok"
            note={`${counts().awaitingPayment} төлбөр хүлээж буй`}
          />
          <Figure
            label="Илгээсэн, төлөөгүй"
            value={money(home().codToCollect)}
            tone="text-bad"
            note={`${home().codOrders} захиалга`}
          />
          <Figure
            label="Дундаж ашиг (өртөгтэй бараа)"
            value={avgMarginPct() === null ? "—" : `${avgMarginPct()}%`}
            tone="text-ink"
            note={`${costedProducts().length} / ${activeProducts().length} бараа өртөгтэй`}
          />
          <Figure
            label="Захиалгын төлөв"
            value={String(counts().toShip)}
            tone="text-ink"
            note={`савлах · ${counts().shipped} хүргэлтэд`}
          />
        </section>

        <div class="grid gap-4 lg:grid-cols-2 lg:items-start lg:gap-5">
          <Panel
            label="Их зарагддаг"
            icon={ChartLineUpIcon}
            title="Хурдан эргэлттэй (30 хоног)"
            href="/products?view=top"
            items={fastMovers()}
            keyOf={(product) => product.id}
            empty="Сүүлийн 30 хоногт борлуулалт бүртгэгдээгүй байна."
          >
            {(product) => (
              <ProductLink
                product={product()}
                note={
                  <>
                    {money(product().price)}
                    <span class="sep">ашиг {marginLabel(product().price, product().cost)}</span>
                  </>
                }
              >
                <div class="text-right">
                  <div class="num text-[14.5px] font-bold text-ink">{product().sold30} ш</div>
                  <div class="num text-[12px] text-ink-3">үлдсэн {product().stock ?? "—"}</div>
                </div>
              </ProductLink>
            )}
          </Panel>

          <div class="flex flex-col gap-4 lg:gap-5">
            <Panel
              label="Дуусах хугацаа"
              title={`Дуусах эрсдэлтэй (≤${LOW_STOCK} ш)`}
              href="/products?view=attention"
              items={lowRunway()}
              keyOf={(product) => product.id}
              empty="Хурдан зарагддаг бараанууд хангалттай нөөцтэй."
            >
              {(product) => {
                const stock = () => product().stock ?? 0;
                const days = () => runwayDays(stock(), product().sold30);

                return (
                  <ProductLink
                    product={product()}
                    note={
                      <>
                        сард {product().sold30} ш
                        <Show when={days() !== null && stock() > 0}>
                          <span class="sep">~{days()} хоног</span>
                        </Show>
                      </>
                    }
                  >
                    <Pill tone={stock() <= 0 ? "owe" : "wait"}>
                      <span class="num">{stock() <= 0 ? "Дууссан" : `${stock()} ш`}</span>
                    </Pill>
                  </ProductLink>
                );
              }}
            </Panel>

            <Panel
              label="Ирж буй ачаа"
              icon={TruckIcon}
              title="Нээлттэй ачаа"
              href="/arrivals"
              items={openBatches()}
              keyOf={(batch) => batch.from}
              empty="Тоолоогүй ачаа алга."
            >
              {(batch) => (
                <a
                  href={`/arrivals/${batch().from}`}
                  class="px-pad block py-3 transition-colors hover:bg-sunk/40"
                >
                  <div class="flex items-center gap-2">
                    <b class="num text-[14.5px] font-bold">{dayRange(batch().from, batch().to)}</b>
                    <span class="num ml-auto text-[13.5px] font-semibold text-ink-2">
                      {batch().received} / {batch().ordered} ш
                    </span>
                    <CaretRightIcon class="size-4 flex-none text-ink-3" />
                  </div>
                  <Meter class="mt-2" done={batch().received} total={batch().ordered} />
                </a>
              )}
            </Panel>
          </div>
        </div>
      </Loaded>
    </div>
  );
}

function Exception(props: {
  href: string;
  tone?: "wait";
  icon?: Icon;
  product?: ProductRow;
  title: string;
  note: string;
  badge: string;
}) {
  return (
    <a
      href={props.href}
      class={cx(
        "px-pad flex items-center gap-3 py-3 transition-colors",
        props.tone === "wait" ? "hover:bg-warn-soft/50" : "hover:bg-bad-soft/40",
      )}
    >
      <Show when={props.product}>
        {(product) => <Tile product={product()} size={40} still framed />}
      </Show>
      <Show when={props.icon}>
        {(icon) => (
          <span
            class={cx(
              "grid size-9 flex-none place-items-center rounded-full",
              props.tone === "wait" ? "bg-warn-soft text-warn" : "bg-bad-soft text-bad",
            )}
          >
            {icon()({ class: "size-[18px]" })}
          </span>
        )}
      </Show>
      <div class="min-w-0 flex-1">
        <div
          class={cx(
            "num clamp-2 text-[14.5px] text-ink",
            props.tone === "wait" ? "font-bold" : "font-semibold",
          )}
        >
          {props.title}
        </div>
        <div class="num text-[13px] text-ink-2">{props.note}</div>
      </div>
      <Pill tone={props.tone ?? "owe"}>
        <span class="num">{props.badge}</span>
      </Pill>
      <CaretRightIcon class="size-4 flex-none text-ink-3" />
    </a>
  );
}

function Figure(props: { label: string; value: string; tone: string; note: string }) {
  return (
    <div class="card pad">
      <div class="label">{props.label}</div>
      <div class={cx("num mt-1.5 text-[26px] leading-none font-bold tracking-tight", props.tone)}>
        {props.value}
      </div>
      <div class="num mt-2 text-[12.5px] text-ink-3">{props.note}</div>
    </div>
  );
}

function Panel<T>(props: {
  label: string;
  icon?: Icon;
  title: string;
  href: string;
  items: ReadonlyArray<T>;
  keyOf: (item: T) => string;
  empty: string;
  children: (item: Accessor<T>) => JSX.Element;
}) {
  return (
    <section class="card overflow-hidden" aria-label={props.label}>
      <div class="px-pad flex items-center gap-2 pt-[var(--pad)] pb-2.5">
        <Show when={props.icon}>{(icon) => icon()({ class: "size-[18px] text-ink-2" })}</Show>
        <h2 class="h-sec flex-1">{props.title}</h2>
        <a href={props.href} class="text-[13.5px] font-semibold text-accent-text">
          Бүгд
        </a>
      </div>
      <Show
        when={props.items.length > 0}
        fallback={<p class="hair-t px-pad py-4 text-[14px] text-ink-3">{props.empty}</p>}
      >
        <div class="divide hair-t">
          <For each={props.items} keyed={props.keyOf}>
            {props.children}
          </For>
        </div>
      </Show>
    </section>
  );
}

function ProductLink(props: { product: ProductRow; note: JSX.Element; children: JSX.Element }) {
  return (
    <a
      href={`/products/${props.product.id}`}
      class="px-pad flex items-center gap-3 py-2.5 transition-colors hover:bg-sunk/40"
    >
      <Tile product={props.product} size={48} still framed />
      <div class="min-w-0 flex-1">
        <div class="clamp-2 text-[14px] leading-snug font-semibold text-ink">
          {props.product.nameMn}
        </div>
        <div class="num text-[12.5px] text-ink-3">{props.note}</div>
      </div>
      {props.children}
    </a>
  );
}
