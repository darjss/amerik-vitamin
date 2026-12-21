import type { StoreConfigView } from "@amerik/contracts";
import * as DateTime from "effect/DateTime";
import { createMemo, Errored, For, Loading, Show } from "solid-js";
import ArrowRightIcon from "~icons/ph/arrow-right-bold";
import BankIcon from "~icons/ph/bank-bold";
import CaretRightIcon from "~icons/ph/caret-right-bold";
import CheckCircleIcon from "~icons/ph/check-circle-bold";
import ClockIcon from "~icons/ph/clock-bold";
import PackageIcon from "~icons/ph/package-bold";
import WarningIcon from "~icons/ph/warning-circle-fill";

import { ApiClient } from "../api/client";
import { runEffect } from "../api/solid-effect";
import { longDate, money } from "../format";
import { Tile } from "../photos";
import { PageHead } from "../shell";
import { HomeSkeleton } from "../skeletons";
import { Pill, Problem } from "../ui";

const UB_ZONE = "Asia/Ulaanbaatar";

const cutoffCountdown = (now: Date, config: StoreConfigView) => {
  const parts = DateTime.toParts(DateTime.makeZonedUnsafe(now, { timeZone: UB_ZONE }));
  const nowMinutes = parts.hour * 60 + parts.minute;
  const cutoffMinutes = config.cutoffHourUb * 60 + config.cutoffMinuteUb;
  const left = cutoffMinutes - nowMinutes;
  const clockLabel = `${String(config.cutoffHourUb).padStart(2, "0")}:${String(config.cutoffMinuteUb).padStart(2, "0")}`;

  return left <= 0
    ? { label: `TU ${clockLabel} · дараагийн ачилт`, passed: true }
    : {
        label: `TU ${clockLabel} · ${Math.floor(left / 60) > 0 ? `${Math.floor(left / 60)}ц ` : ""}${left % 60}м үлдсэн`,
        passed: false,
      };
};

export default function Home() {
  const home = createMemo(() => runEffect(ApiClient.use((api) => api.home())));
  const config = createMemo(() => runEffect(ApiClient.use((api) => api.storeConfig())));

  const khanCredits = createMemo(() =>
    runEffect(ApiClient.use((api) => api.listUnmatchedKhanCredits())),
  );

  const now = createMemo(() => runEffect(DateTime.nowAsDate));

  const date = () => longDate(now());
  const cutoff = () => cutoffCountdown(now(), config());

  return (
    <div>
      <PageHead
        title="Нүүр"
        brand
        sub={
          <span class="num">
            {date().weekday}, {date().date}
          </span>
        }
        action={
          <a href="/cockpit" class="btn btn-line btn-sm">
            Кокпит
          </a>
        }
      />

      <Errored fallback={(error) => <Problem error={error()} />}>
        <Loading fallback={<HomeSkeleton />}>
          <div class="enter grid gap-3 lg:max-w-[1120px] lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-start lg:gap-5">
            <div class="flex min-w-0 flex-col gap-3 lg:gap-5">
              <section
                class="overflow-hidden rounded-[var(--radius-lg)] bg-primary text-on-primary"
                aria-label="Одоо хийх"
              >
                <div class="pad">
                  <div class="num flex items-center gap-1.5 text-[13px] font-semibold opacity-80">
                    <ClockIcon class="size-4 flex-none" />
                    <span>{cutoff().label}</span>
                  </div>
                  <Show
                    when={home().toShip > 0}
                    fallback={
                      <div class="mt-2 flex items-center gap-2.5 text-[17px] font-semibold">
                        <CheckCircleIcon class="size-6 flex-none" />
                        <span>Савлах захиалга алга. Бүх ажил хийгдсэн.</span>
                      </div>
                    }
                  >
                    <div class="num mt-1.5 text-[22px] font-bold leading-snug tracking-tight">
                      {home().toShip} илгээмж · {home().toShipPieces} ш савлах
                    </div>
                    <div class="mt-3.5 flex flex-wrap items-center gap-3">
                      <a
                        href="/pack"
                        class="btn btn-round bg-surface px-5 text-ink hover:opacity-90"
                      >
                        <PackageIcon class="size-[18px]" />
                        Савлах
                        <ArrowRightIcon class="size-4" />
                      </a>
                      <Show when={home().awaitingPayment > 0}>
                        <a
                          href="/orders?view=awaiting"
                          class="num text-[14px] font-semibold underline decoration-1 underline-offset-4 opacity-85 hover:opacity-100"
                        >
                          {home().awaitingPayment} төлбөр шалгах
                        </a>
                      </Show>
                    </div>
                  </Show>
                </div>
              </section>

              <Show when={khanCredits().length > 0}>
                <a
                  href="/orders?view=khan"
                  class="card pad flex items-center gap-3 border-warn/30 bg-warn-soft/50 transition-colors hover:bg-warn-soft"
                >
                  <span class="grid size-11 flex-none place-items-center rounded-full bg-warn-soft text-warn">
                    <WarningIcon class="size-5" />
                  </span>
                  <div class="min-w-0 flex-1">
                    <div class="num text-[15px] font-bold text-ink">
                      {khanCredits().length} холбогдоогүй Хаан SMS
                    </div>
                    <div class="text-[13px] text-ink-2">Захиалгатай 1-товшилтоор холбоно уу</div>
                  </div>
                  <CaretRightIcon class="size-5 flex-none text-ink-3" />
                </a>
              </Show>

              <Show when={home().shelf.length > 0}>
                <section class="card pad" aria-label="Өнөөдөр савлах бараа">
                  <div class="mb-3 flex items-center justify-between">
                    <h2 class="h-sec">Өнөөдөр тавиураас авах</h2>
                    <a href="/pack" class="text-[13.5px] font-semibold text-accent-text">
                      Бүгд
                    </a>
                  </div>
                  <div class="grid grid-cols-3 gap-3">
                    <For each={home().shelf.slice(0, 6)} keyed={(product) => product.productId}>
                      {(product) => (
                        <a href="/pack" class="block">
                          <Tile
                            product={product()}
                            quantity={product().quantity}
                            ring="card"
                            framed
                            still
                          />
                          <div class="clamp-2 mt-2 text-[13px] leading-snug font-semibold text-ink">
                            {product().name}
                          </div>
                        </a>
                      )}
                    </For>
                  </div>
                </section>
              </Show>
            </div>

            <div class="flex min-w-0 flex-col gap-3 lg:gap-5">
              <section class="card pad" aria-label="Мөнгө">
                <div class="label mb-2">Мөнгө · өнөөдөр</div>
                <div class="grid grid-cols-2 gap-4">
                  <div>
                    <div class="num text-[24px] leading-tight font-bold tracking-tight text-bad lg:text-[26px]">
                      {money(home().codToCollect)}
                    </div>
                    <div class="num mt-0.5 text-[13px] text-ink-2">
                      {home().codOrders} COD илгээмжээс авах
                    </div>
                  </div>
                  <div class="border-l border-line pl-4">
                    <div class="num text-[24px] leading-tight font-bold tracking-tight text-ok lg:text-[26px]">
                      {money(home().paidToday)}
                    </div>
                    <div class="mt-0.5 text-[13px] text-ink-2">Өнөөдөр орсон</div>
                  </div>
                </div>
                <Show when={home().awaitingPayment > 0}>
                  <a
                    href="/orders?view=awaiting"
                    class="hair-t mt-3.5 flex items-center gap-2.5 pt-3 text-[14px] font-semibold text-ink"
                  >
                    <BankIcon class="size-4 flex-none text-warn" />
                    <span class="num flex-1">{home().awaitingPayment} төлбөр хүлээж байна</span>
                    <CaretRightIcon class="size-4 flex-none text-ink-3" />
                  </a>
                </Show>
              </section>

              <Show when={home().lowStock.length > 0}>
                <section class="card overflow-hidden" aria-label="Дуусаж буй бараа">
                  <div class="px-pad flex items-center pt-[var(--pad)] pb-2">
                    <h2 class="h-sec flex-1">Хурдан дуусч буй</h2>
                    <a
                      href="/products?view=attention"
                      class="text-[13.5px] font-semibold text-accent-text"
                    >
                      Бүгд
                    </a>
                  </div>
                  <div class="divide px-pad pb-1">
                    <For each={home().lowStock} keyed={(product) => product.productId}>
                      {(product) => (
                        <a
                          href={`/products/${product().productId}`}
                          class="flex items-center gap-3 py-2.5 transition-opacity hover:opacity-80"
                        >
                          <Tile product={product()} size={52} still framed />
                          <div class="min-w-0 flex-1">
                            <div class="clamp-2 text-[14px] leading-snug font-semibold text-ink">
                              {product().name}
                            </div>
                            <div class="text-[12.5px] text-ink-3">
                              {product().brand} · {product().count} ш
                            </div>
                          </div>
                          <Show
                            when={product().stock > 0}
                            fallback={<Pill tone="owe">Дууссан</Pill>}
                          >
                            <Pill tone="wait">{product().stock} үлдсэн</Pill>
                          </Show>
                        </a>
                      )}
                    </For>
                  </div>
                </section>
              </Show>
            </div>
          </div>
        </Loading>
      </Errored>
    </div>
  );
}
