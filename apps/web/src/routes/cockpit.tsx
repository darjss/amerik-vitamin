import { LOW_STOCK } from "@amerik/contracts";
import { createMemo, Errored, For, Loading, Show } from "solid-js";
import BankIcon from "~icons/ph/bank-bold";
import CaretRightIcon from "~icons/ph/caret-right-bold";
import ChartLineUpIcon from "~icons/ph/chart-line-up-bold";
import CheckCircleIcon from "~icons/ph/check-circle-bold";
import PackageIcon from "~icons/ph/package-bold";
import TruckIcon from "~icons/ph/truck-bold";
import WarningIcon from "~icons/ph/warning-circle-fill";

import { ApiClient } from "../api/client";
import { runEffect } from "../api/solid-effect";
import { dayRange, money } from "../format";
import { Tile } from "../photos";
import { marginLabel } from "../products";
import { PageHead } from "../shell";
import { HomeSkeleton } from "../skeletons";
import { cx } from "../styles";
import { Pill, Problem } from "../ui";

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
        .filter(
          (line) =>
            line.tick?.shortageQty !== null &&
            line.tick?.shortageQty !== undefined &&
            line.tick.shortageQty > 0,
        )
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
        (product) =>
          product.stock !== null && product.stock <= LOW_STOCK && product.sold30 > 0,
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

      <Errored fallback={(error) => <Problem error={error()} />}>
        <Loading fallback={<HomeSkeleton />}>
          <div class="enter grid gap-4 lg:max-w-[1160px] lg:gap-5">
            <section class="card overflow-hidden" aria-label="Анхаарах зүйлс">
              <div class="px-pad flex items-center gap-2 pt-[var(--pad)] pb-2.5">
                <Show
                  when={hasExceptions()}
                  fallback={<CheckCircleIcon class="size-[18px] text-ok" />}
                >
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
                    Холбогдоогүй SMS, дутагдсан сав, шийдэгдээгүй хуучин мөр болон хасах үлдэгдэл
                    алга.
                  </p>
                }
              >
                <div class="divide hair-t">
                  <Show when={khanCredits().length > 0}>
                    <a
                      href="/orders?view=khan"
                      class="px-pad flex items-center gap-3 py-3 transition-colors hover:bg-warn-soft/50"
                    >
                      <span class="grid size-9 flex-none place-items-center rounded-full bg-warn-soft text-warn">
                        <BankIcon class="size-[18px]" />
                      </span>
                      <div class="min-w-0 flex-1">
                        <div class="num text-[14.5px] font-bold text-ink">
                          {khanCredits().length} холбогдоогүй Хаан 7435 SMS
                        </div>
                        <div class="text-[13px] text-ink-2">
                          Захиалгатай холбож савлах дараалал руу оруулна уу
                        </div>
                      </div>
                      <Pill tone="wait">Шалгах</Pill>
                      <CaretRightIcon class="size-4 flex-none text-ink-3" />
                    </a>
                  </Show>

                  <For each={shortageLines()} keyed={(item) => `${item.orderId}-${item.productId}`}>
                    {(item) => (
                      <a
                        href={`/orders/${item().orderId}`}
                        class="px-pad flex items-center gap-3 py-3 transition-colors hover:bg-bad-soft/40"
                      >
                        <span class="grid size-9 flex-none place-items-center rounded-full bg-bad-soft text-bad">
                          <PackageIcon class="size-[18px]" />
                        </span>
                        <div class="min-w-0 flex-1">
                          <div class="clamp-2 text-[14.5px] font-semibold text-ink">
                            #{item().number} · {item().name}
                          </div>
                          <div class="num text-[13px] text-ink-2">
                            Тавиур дээр {item().shortageQty} ш дутуу тэмдэглэсэн
                          </div>
                        </div>
                        <Pill tone="owe">Дутуу</Pill>
                        <CaretRightIcon class="size-4 flex-none text-ink-3" />
                      </a>
                    )}
                  </For>

                  <For each={legacyBlockedOrders()} keyed={(order) => order.id}>
                    {(order) => (
                      <a
                        href={`/orders/${order().id}`}
                        class="px-pad flex items-center gap-3 py-3 transition-colors hover:bg-bad-soft/40"
                      >
                        <span class="grid size-9 flex-none place-items-center rounded-full bg-bad-soft text-bad">
                          <WarningIcon class="size-[18px]" />
                        </span>
                        <div class="min-w-0 flex-1">
                          <div class="num text-[14.5px] font-semibold text-ink">
                            #{order().number} · Шийдэгдээгүй хуучин мөр
                          </div>
                          <div class="num text-[13px] text-ink-2">
                            {order().unresolvedLegacyLines.length} мөр холбогдоогүй тул савлах
                            түгжигдсэн
                          </div>
                        </div>
                        <Pill tone="owe">Блок</Pill>
                        <CaretRightIcon class="size-4 flex-none text-ink-3" />
                      </a>
                    )}
                  </For>

                  <For each={negativeStockProducts()} keyed={(product) => product.id}>
                    {(product) => (
                      <a
                        href={`/products/${product().id}`}
                        class="px-pad flex items-center gap-3 py-3 transition-colors hover:bg-bad-soft/40"
                      >
                        <Tile product={product()} size={40} still framed />
                        <div class="min-w-0 flex-1">
                          <div class="clamp-2 text-[14.5px] font-semibold text-ink">
                            {product().nameMn}
                          </div>
                          <div class="text-[13px] text-ink-2">Хэт зарагдсан / хасах үлдэгдэл</div>
                        </div>
                        <Pill tone="owe">
                          <span class="num">{product().stock} ш</span>
                        </Pill>
                        <CaretRightIcon class="size-4 flex-none text-ink-3" />
                      </a>
                    )}
                  </For>
                </div>
              </Show>
            </section>

            <section class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Мөнгө ба ашиг">
              <div class="card pad">
                <div class="label">Өнөөдөр орсон</div>
                <div class="num mt-1.5 text-[26px] leading-none font-bold tracking-tight text-ok">
                  {money(home().paidToday)}
                </div>
                <div class="num mt-2 text-[12.5px] text-ink-3">
                  {counts().awaitingPayment} төлбөр хүлээж буй
                </div>
              </div>

              <div class="card pad">
                <div class="label">Курьерээс авах COD</div>
                <div class="num mt-1.5 text-[26px] leading-none font-bold tracking-tight text-bad">
                  {money(home().codToCollect)}
                </div>
                <div class="num mt-2 text-[12.5px] text-ink-3">
                  {home().codOrders} COD илгээмж
                </div>
              </div>

              <div class="card pad">
                <div class="label">Дундаж ашиг (өртөгтэй бараа)</div>
                <div class="num mt-1.5 text-[26px] leading-none font-bold tracking-tight text-ink">
                  {avgMarginPct() === null ? "—" : `${avgMarginPct()}%`}
                </div>
                <div class="num mt-2 text-[12.5px] text-ink-3">
                  {costedProducts().length} / {activeProducts().length} бараа өртөгтэй
                </div>
              </div>

              <div class="card pad">
                <div class="label">Захиалгын төлөв</div>
                <div class="num mt-1.5 text-[26px] leading-none font-bold tracking-tight text-ink">
                  {counts().toShip}
                </div>
                <div class="num mt-2 text-[12.5px] text-ink-3">
                  савлах · {counts().shipped} хүргэлтэд
                </div>
              </div>
            </section>

            <div class="grid gap-4 lg:grid-cols-2 lg:items-start lg:gap-5">
              <section class="card overflow-hidden" aria-label="Их зарагддаг">
                <div class="px-pad flex items-center gap-2 pt-[var(--pad)] pb-2.5">
                  <ChartLineUpIcon class="size-[18px] text-ink-2" />
                  <h2 class="h-sec flex-1">Хурдан эргэлттэй (30 хоног)</h2>
                  <a href="/products?view=top" class="text-[13.5px] font-semibold text-accent-text">
                    Бүгд
                  </a>
                </div>
                <Show
                  when={fastMovers().length > 0}
                  fallback={
                    <p class="hair-t px-pad py-4 text-[14px] text-ink-3">
                      Сүүлийн 30 хоногт борлуулалт бүртгэгдээгүй байна.
                    </p>
                  }
                >
                  <div class="divide hair-t">
                    <For each={fastMovers()} keyed={(product) => product.id}>
                      {(product) => (
                        <a
                          href={`/products/${product().id}`}
                          class="px-pad flex items-center gap-3 py-2.5 transition-colors hover:bg-sunk/40"
                        >
                          <Tile product={product()} size={48} still framed />
                          <div class="min-w-0 flex-1">
                            <div class="clamp-2 text-[14px] leading-snug font-semibold text-ink">
                              {product().nameMn}
                            </div>
                            <div class="num text-[12.5px] text-ink-3">
                              {money(product().price)}
                              <span class="sep">
                                ашиг {marginLabel(product().price, product().cost)}
                              </span>
                            </div>
                          </div>
                          <div class="text-right">
                            <div class="num text-[14.5px] font-bold text-ink">
                              {product().sold30} ш
                            </div>
                            <div class="num text-[12px] text-ink-3">
                              үлдсэн {product().stock === null ? "—" : product().stock}
                            </div>
                          </div>
                        </a>
                      )}
                    </For>
                  </div>
                </Show>
              </section>

              <div class="flex flex-col gap-4 lg:gap-5">
                <section class="card overflow-hidden" aria-label="Дуусах хугацаа">
                  <div class="px-pad flex items-center pt-[var(--pad)] pb-2.5">
                    <h2 class="h-sec flex-1">Дуусах эрсдэлтэй (≤{LOW_STOCK} ш)</h2>
                    <a
                      href="/products?view=attention"
                      class="text-[13.5px] font-semibold text-accent-text"
                    >
                      Бүгд
                    </a>
                  </div>
                  <Show
                    when={lowRunway().length > 0}
                    fallback={
                      <p class="hair-t px-pad py-4 text-[14px] text-ink-3">
                        Хурдан зарагддаг бараанууд хангалттай нөөцтэй.
                      </p>
                    }
                  >
                    <div class="divide hair-t">
                      <For each={lowRunway()} keyed={(product) => product.id}>
                        {(product) => {
                          const stock = () => product().stock ?? 0;
                          const days = () => runwayDays(stock(), product().sold30);

                          return (
                            <a
                              href={`/products/${product().id}`}
                              class="px-pad flex items-center gap-3 py-2.5 transition-colors hover:bg-sunk/40"
                            >
                              <Tile product={product()} size={48} still framed />
                              <div class="min-w-0 flex-1">
                                <div class="clamp-2 text-[14px] leading-snug font-semibold text-ink">
                                  {product().nameMn}
                                </div>
                                <div class="num text-[12.5px] text-ink-3">
                                  сард {product().sold30} ш
                                  <Show when={days() !== null && stock() > 0}>
                                    <span class="sep">~{days()} хоног</span>
                                  </Show>
                                </div>
                              </div>
                              <Pill tone={stock() <= 0 ? "owe" : "wait"}>
                                <span class="num">{stock() <= 0 ? "Дууссан" : `${stock()} ш`}</span>
                              </Pill>
                            </a>
                          );
                        }}
                      </For>
                    </div>
                  </Show>
                </section>

                <section class="card overflow-hidden" aria-label="Ирж буй ачаа">
                  <div class="px-pad flex items-center gap-2 pt-[var(--pad)] pb-2.5">
                    <TruckIcon class="size-[18px] text-ink-2" />
                    <h2 class="h-sec flex-1">Нээлттэй ачаа</h2>
                    <a href="/arrivals" class="text-[13.5px] font-semibold text-accent-text">
                      Бүгд
                    </a>
                  </div>
                  <Show
                    when={openBatches().length > 0}
                    fallback={
                      <p class="hair-t px-pad py-4 text-[14px] text-ink-3">
                        Тоолоогүй ачаа алга.
                      </p>
                    }
                  >
                    <div class="divide hair-t">
                      <For each={openBatches()} keyed={(batch) => batch.from}>
                        {(batch) => {
                          const ratio = () =>
                            batch().ordered > 0
                              ? Math.min(1, batch().received / batch().ordered)
                              : 0;

                          return (
                            <a
                              href={`/arrivals/${batch().from}`}
                              class="px-pad block py-3 transition-colors hover:bg-sunk/40"
                            >
                              <div class="flex items-center gap-2">
                                <b class="num text-[14.5px] font-bold">
                                  {dayRange(batch().from, batch().to)}
                                </b>
                                <span
                                  class={cx(
                                    "num ml-auto text-[13.5px] font-semibold text-ink-2",
                                  )}
                                >
                                  {batch().received} / {batch().ordered} ш
                                </span>
                                <CaretRightIcon class="size-4 flex-none text-ink-3" />
                              </div>
                              <div class="meter mt-2">
                                <i style={{ transform: `scaleX(${ratio()})` }} />
                              </div>
                            </a>
                          );
                        }}
                      </For>
                    </div>
                  </Show>
                </section>
              </div>
            </div>
          </div>
        </Loading>
      </Errored>
    </div>
  );
}
