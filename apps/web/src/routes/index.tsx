import type { StoreConfigView } from "@amerik/contracts";
import * as DateTime from "effect/DateTime";
import { createMemo, Errored, For, Loading, Show, useContext } from "solid-js";
import ArrowRightIcon from "~icons/ph/arrow-right-bold";
import BankIcon from "~icons/ph/bank-bold";
import CaretRightIcon from "~icons/ph/caret-right-bold";
import ClockIcon from "~icons/ph/clock-bold";
import PackageIcon from "~icons/ph/package-bold";
import WarningIcon from "~icons/ph/warning-circle-fill";

import { longDate, money, runEffect } from "@amerik/sdk";

import sleepingSun from "../assets/sewn/s4.avif";
import walkingSun from "../assets/sewn/walker.avif";
import { Tile } from "../components/Photos";
import { PageHead } from "../components/Shell";
import { HomeSkeleton } from "../components/Skeletons";
import { Pill, Problem } from "../components/Ui";
import { preloadWith, Reads } from "../lib/reads";

export const route = {
  preload: preloadWith((reads) => {
    reads.home.preload();
    reads.storeConfig.preload();
    reads.khanCredits.preload();
  }),
};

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
  const reads = useContext(Reads);
  const home = reads.home.createRead(() => []);
  const config = reads.storeConfig.createRead(() => []);
  const khanCredits = reads.khanCredits.createRead(() => []);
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
      />

      <Errored fallback={(error) => <Problem error={error()} />}>
        <Loading fallback={<HomeSkeleton />}>
          <div class="enter grid gap-3 lg:max-w-[1120px] lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-start lg:gap-5">
            <div class="flex min-w-0 flex-col gap-3 lg:gap-5">
              <section class="card card-butter pad" aria-label="Одоо хийх">
                <div class="num flex items-center gap-1.5 text-[13.5px] font-semibold text-hi-text">
                  <ClockIcon class="size-4 flex-none" />
                  <span>{cutoff().label}</span>
                </div>
                <Show
                  when={home().toShip > 0}
                  fallback={
                    <div class="mt-1 flex items-center gap-3 text-[19px] leading-snug font-bold tracking-tight">
                      <img
                        src={sleepingSun}
                        alt=""
                        width={230}
                        height={220}
                        class="h-auto w-28 flex-none"
                      />
                      <span>Савлах захиалга алга. Бүх ажил хийгдсэн.</span>
                    </div>
                  }
                >
                  <div class="flex items-end gap-2">
                    <div class="display num flex-1 pb-2.5 text-[28px] leading-[1.1] lg:text-[34px]">
                      <span class="whitespace-nowrap">{home().toShip} илгээмж ·</span>{" "}
                      <span class="whitespace-nowrap">{home().toShipPieces} ш савлах</span>
                    </div>
                    <img
                      src={walkingSun}
                      alt=""
                      width={220}
                      height={273}
                      class="-mt-6 -mb-1 h-auto w-[92px] flex-none"
                    />
                  </div>
                  <div class="flex flex-col gap-3">
                    <a href="/pack" class="btn btn-primary btn-lg w-full">
                      <PackageIcon class="size-[18px]" />
                      Савлах
                      <ArrowRightIcon class="size-4" />
                    </a>
                    <Show when={home().awaitingPayment > 0}>
                      <a
                        href="/orders?view=awaiting"
                        class="num text-[14.5px] font-bold text-accent-text underline decoration-dashed decoration-2 underline-offset-4"
                      >
                        {home().awaitingPayment} төлбөр шалгах
                      </a>
                    </Show>
                  </div>
                </Show>
              </section>

              <Show when={khanCredits().length > 0}>
                <a href="/orders?view=khan" class="card pad flex items-center gap-3 bg-warn-soft">
                  <span class="grid size-11 flex-none place-items-center rounded-full bg-surface text-warn">
                    <WarningIcon class="size-6" />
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
                  <div class="mb-2 flex items-center justify-between">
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
                          <i class="plank" aria-hidden="true" />
                          <div class="clamp-2 mt-1.5 text-[13px] leading-snug font-semibold text-ink">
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
                      {home().codOrders} илгээсэн захиалга төлөөгүй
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
                    class="hair-t mt-3 flex items-center gap-2.5 pt-3.5 text-[14px] font-semibold text-ink"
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
