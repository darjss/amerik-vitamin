import type { StoreCatalog, StoreProductCard } from "@amerik/contracts";
import { money } from "@amerik/sdk/format";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";

import { Art } from "../components/Art";
import { SearchForm } from "../components/SearchForm";
import { toCartProductSeed } from "../lib/cart";
import { inCollection, potencyNumber, sortShelf } from "../lib/collections";
import { KIND_LINKS } from "../lib/navigation";
import { familyOf } from "../lib/relatives";
import { countText, formatCutoffTime, productStockState, supply } from "../lib/store-format";
import { StaticBottleImage } from "./frame-helpers";
import { TextLink } from "../ui/Button";
import { scrap } from "../ui/Form";
import { PhotoPatch } from "../ui/Photo";
import { Heading } from "../ui/Text";

const CUT_OUTS = new Map([
  [
    "naturebell-magnesium-glycinate-500-mg-240-capsules",
    { name: "glycinate", width: 251, height: 470 },
  ],
  [
    "micro-ingredients-vitamin-d3-k2-5-000-iu-100-mcg-300-softgels-in-coconut-oil",
    { name: "pouch", width: 353, height: 490 },
  ],
  [
    "micro-ingredients-omega-3-fish-oil-4-200-mg-1-200-mg-900-mg-240-softgels-lemon-flavor",
    { name: "fish", width: 340, height: 463 },
  ],
  [
    "naturebell-vitamin-d3-k2-5-000-iu-100-mcg-240-softgels-in-coconut-oil",
    { name: "d3", width: 275, height: 490 },
  ],
  [
    "naturebell-vitamin-d3-k2-10-000-iu-200-mcg-240-softgels-in-coconut-oil",
    { name: "double", width: 262, height: 490 },
  ],
  [
    "naturebell-magnesium-complex-500-mg-300-capsules",
    { name: "complex", width: 254, height: 470 },
  ],
  [
    "naturebell-antarctic-krill-oil-2-000-mg-240-softgels-vanilla-flavor",
    { name: "krill", width: 340, height: 441 },
  ],
]);

const HERO_COUNT = 3;

const SHELF_COUNT = 8;

const BEST_SELLER_COUNT = 24;

const PLENTY = 10;

const countedStock = ({ stock }: StoreProductCard) => stock ?? 0;

const isPlenty = (product: StoreProductCard) => countedStock(product) >= PLENTY;

const rankForHome = (products: ReadonlyArray<StoreProductCard>) => {
  const mostStocked = products
    .filter((product) => productStockState(product.stock) !== "out")
    .toSorted((a, b) => countedStock(b) - countedStock(a));

  const ranked = sortShelf(mostStocked, undefined);
  const best = ranked.slice(0, BEST_SELLER_COUNT);

  return [
    ...best.filter(isPlenty),
    ...best.filter((product) => !isPlenty(product)),
    ...ranked.slice(BEST_SELLER_COUNT),
  ];
};

const oneOfEach = (
  products: ReadonlyArray<StoreProductCard>,
  kindOf: (product: StoreProductCard) => string,
) => [...Map.groupBy(products, kindOf).values()].flatMap((alike) => alike.slice(0, 1));

const lineupOf = (
  ranked: ReadonlyArray<StoreProductCard>,
  shown: ReadonlySet<StoreProductCard>,
) => {
  const bottles = oneOfEach(
    ranked.filter((product) => product.form === "softgel" && inCollection(product, "vitamin-d")),
    (product) => `${product.potency} ${product.count}`,
  );

  const unseen = bottles.filter((product) => !shown.has(product));

  return (unseen.length > 2 ? unseen : bottles)
    .slice(0, SHELF_COUNT)
    .toSorted((a, b) => potencyNumber(a) - potencyNumber(b) || a.price - b.price);
};

const PAIRS = [
  {
    kinds: ["vitamin-d-5000", "vitamin-d-10000"],
    pairShelf: "d3-pair",
    shelf: "vitamin-d",
    title: "5,000 уу, 10,000 уу?",
    text: "Хоёулаа Д3. Нэг удаад уух хэмжээ нь өөр.",
  },
  {
    kinds: ["magnesium-glycinate", "magnesium-complex"],
    pairShelf: "magnesium",
    shelf: "magnesium",
    title: "Глицинат уу, комплекс уу?",
    text: "Нэг нь ганц төрлийн магни, нөгөө нь хэд хэд нийлсэн.",
  },
  {
    kinds: ["omega-fish", "omega-krill"],
    pairShelf: "omega-pair",
    shelf: "omega",
    title: "Загас уу, крилл үү?",
    text: "Омега-3-ын хоёр эх үүсвэр.",
  },
] as const;

const pairsOf = (ranked: ReadonlyArray<StoreProductCard>, shown: ReadonlySet<StoreProductCard>) =>
  PAIRS.flatMap(({ kinds, pairShelf, shelf, title, text }) => {
    const products = kinds.flatMap((kind) => {
      const alike = ranked.filter((product) => inCollection(product, kind));

      return alike.find((product) => isPlenty(product) && !shown.has(product)) ?? alike[0] ?? [];
    });

    const onPairShelf = products.every((product) => inCollection(product, pairShelf));

    return products.length === kinds.length
      ? [{ products, href: `/c/${onPairShelf ? pairShelf : shelf}`, title, text }]
      : [];
  });

export const pickHomeProducts = (products: ReadonlyArray<StoreProductCard>) => {
  const ranked = rankForHome(products);

  const picks = [...new Set([...oneOfEach(ranked, familyOf), ...ranked])].slice(
    0,
    HERO_COUNT + SHELF_COUNT,
  );

  const hero = [
    ...picks.filter(({ slug }) => CUT_OUTS.has(slug)),
    ...picks.filter(({ slug }) => !CUT_OUTS.has(slug)),
  ].slice(0, HERO_COUNT);

  const lineup = lineupOf(ranked, new Set(picks));
  const cutOuts = ranked.filter(({ slug }) => CUT_OUTS.has(slug));

  return {
    hero,
    shelf: picks.filter((product) => !hero.includes(product)),
    lineup,
    pairs: pairsOf(ranked, new Set([...picks, ...lineup])),
    traveller: cutOuts.find((product) => !hero.includes(product)) ?? cutOuts[0],
  };
};

type HomeProducts = ReturnType<typeof pickHomeProducts>;

function Bottle(props: { product: StoreProductCard; eager?: boolean; alt?: string }) {
  return (
    <Show
      when={CUT_OUTS.get(props.product.slug)}
      fallback={
        <PhotoPatch frame="polaroid" class="aspect-2/3 h-full">
          <StaticBottleImage
            src={props.product.images[0]}
            alt={props.alt ?? ""}
            width={240}
            eager={props.eager}
          />
        </PhotoPatch>
      }
    >
      {(art) => (
        <Art
          {...art()}
          folder="print"
          alt={props.alt}
          eager={props.eager}
          class="h-full w-auto max-w-none drop-shadow-cut"
        />
      )}
    </Show>
  );
}

function HeroBottle(props: { index: number; product: StoreProductCard }) {
  return (
    <a href={`/p/${props.product.slug}`} preload="viewport" class="group relative">
      <span
        data-photo="hero"
        class={[
          "flex justify-center transition-transform duration-300 ease-spring group-hover:-translate-y-3",
          props.index === 1
            ? "h-[min(50vw,clamp(250px,21vw,360px))]"
            : "h-[min(46vw,clamp(230px,17.5vw,300px))]",
        ]}
      >
        <Bottle product={props.product} alt={props.product.nameMn} eager />
      </span>
      <span class="absolute inset-x-0 -bottom-5 text-center">
        <b class="weave stitched inline-block -rotate-2 rounded-cloth bg-surface px-3 py-2 text-md leading-none font-black tracking-tight shadow-lift outline-accent/30 transition-transform duration-300 ease-spring group-hover:rotate-12 group-odd:rotate-3">
          {money(props.product.price)}
        </b>
      </span>
    </a>
  );
}

export function HomeHero(props: {
  products: ReadonlyArray<StoreProductCard>;
  children: JSX.Element;
}) {
  return (
    <section
      class="relative h-[clamp(480px,128vw,600px)] overflow-clip bg-sky md:h-[clamp(520px,42vw,720px)]"
      aria-label="Amerik Vitamin"
    >
      <Art
        name="meadow-tall"
        wide="meadow-wide"
        width={900}
        height={1350}
        class="absolute inset-0 size-full object-cover object-bottom"
        priority
      />
      <h1 class="absolute inset-x-0 top-4.5 z-3 has-[~section]:opacity-0 md:top-8">
        <Art
          name="patch"
          width={520}
          height={296}
          alt="Amerik Vitamin"
          eager
          class="mx-auto h-auto w-[min(74vw,400px)] -rotate-2 md:w-[clamp(300px,25vw,400px)] drop-shadow-cut"
        />
      </h1>
      <button
        type="button"
        class="hero-sun absolute top-[32%] right-[max(3%,calc(50%-360px))] z-2 w-28 animate-bob md:top-[16%] md:w-40"
        data-jump=""
        aria-label="Нар"
      >
        <Art name="s1" width={230} height={231} eager />
      </button>
      <div class="absolute inset-x-0 bottom-8.5 z-2 flex items-end justify-center">
        <For each={props.products} keyed={false}>
          {(product, index) => <HeroBottle index={index} product={product()} />}
        </For>
      </div>
      {props.children}
    </section>
  );
}

export function HomeKinds(props: { help: JSX.Element }) {
  return (
    <div class="torn">
      <div class="mx-auto max-w-shell px-4 pt-6">
        <Heading size="display">Юу авах вэ?</Heading>
        <div class="mt-5 grid gap-5 lg:grid-cols-[1fr_620px] lg:items-center lg:gap-10">
          <div class="space-y-4">
            <div class="md:hidden">
              <SearchForm field="home-search" />
            </div>
            {props.help}
          </div>
          <nav class="grid grid-cols-5 gap-1" aria-label="Түгээмэл ангилал">
            <For each={KIND_LINKS} keyed={false}>
              {(kind) => (
                <a
                  href={kind().href}
                  preload="viewport"
                  class="group flex flex-col items-center gap-1.5 py-1.5 text-center text-xs leading-tight font-bold md:text-base"
                >
                  <Art
                    {...kind().art}
                    class="h-14 w-full object-contain drop-shadow-cut transition-transform duration-300 ease-spring group-hover:scale-115 group-hover:-rotate-12 md:h-20"
                  />
                  {kind().label}
                </a>
              )}
            </For>
          </nav>
        </div>
      </div>
    </div>
  );
}

function BandText(props: { total: number; hidden?: boolean }) {
  return (
    <>
      <span aria-hidden={props.hidden ? "true" : undefined}>{props.total} төрлийн бараа</span>
      <span aria-hidden={props.hidden ? "true" : undefined}>Америкаас авчирна</span>
      <span aria-hidden={props.hidden ? "true" : undefined}>Улаанбаатарт хүргэнэ</span>
      <span aria-hidden={props.hidden ? "true" : undefined}>Орон нутаг руу явуулна</span>
    </>
  );
}

export function HomeBand(props: { total: number }) {
  return (
    <div class="band weave relative z-6 -mx-2 mt-13 -rotate-1 overflow-clip border-y-2 border-dashed border-accent bg-orange py-3 shadow-lift">
      <p class="flex w-max gap-9 text-xl font-black tracking-tighter">
        <BandText total={props.total} />
        <BandText total={props.total} hidden />
        <BandText total={props.total} hidden />
      </p>
    </div>
  );
}

function RackBottle(props: { product: StoreProductCard }) {
  const amounts = () => supply(props.product);

  return (
    <li data-hop="" class="group relative w-(--w) flex-none snap-center px-2.5 pb-4.5">
      <a href={`/p/${props.product.slug}`} preload="viewport">
        <span class="flex items-baseline gap-1 text-4xl leading-none font-black tracking-tighter text-accent">
          {(props.product.potency ?? "").split(" ")[0]}
          <small class="text-lg tracking-normal">IU</small>
        </span>
        <span class="mt-2 mb-7.5 block h-54 md:h-[clamp(216px,38cqh,340px)]">
          <PhotoPatch
            frame="polaroid"
            class="h-full group-odd:-rotate-1 group-even:rotate-1 group-hover:-translate-y-3"
          >
            <StaticBottleImage
              src={props.product.images[0]}
              alt={props.product.nameMn}
              width={240}
            />
          </PhotoPatch>
        </span>
        <dl class="min-h-28 text-sm leading-snug">
          <dt class="font-bold">{props.product.brandName}</dt>
          <dd>
            {countText(props.product)}
            <Show when={amounts().days}>{(days) => <>, {days()} хоног</>}</Show>
          </dd>
          <dd>
            <b class="text-lg font-black tracking-tight">{money(props.product.price)}</b>
          </dd>
          <Show when={amounts().perDay}>{(perDay) => <dd>Өдөрт {money(perDay())}</dd>}</Show>
        </dl>
      </a>
      <button
        type="button"
        class="sew-button absolute! right-3.5 bottom-5.5"
        data-cart-seed={JSON.stringify(toCartProductSeed(props.product))}
        aria-label={`Сагсанд нэмэх: ${props.product.nameMn}`}
      >
        +
      </button>
    </li>
  );
}

export function HomeLineup(props: { products: HomeProducts["lineup"] }) {
  return (
    <Show when={props.products.length > 2}>
      <section class="pin lineup mt-14" style={{ "--n": String(props.products.length) }}>
        <div class="stage weave bg-peach">
          <div class="relative z-9 mx-auto max-w-270 px-5 pt-6.5">
            <Heading size="display">Аль Д3-ыг авах вэ?</Heading>
            <p class="mt-2 max-w-[34ch] text-md font-medium">
              Нэг удаагийн хэмжээнд орсон IU, ширхэг, үнээр нь эгнүүлэв.
            </p>
            <TextLink class="mt-2 inline-block" href="/c/vitamin-d">
              Бүх Д3-ыг харах
            </TextLink>
          </div>
          <ul class="rack moves no-scrollbar absolute bottom-0 left-0 flex max-w-full snap-x snap-proximity overflow-x-auto px-5">
            <For each={props.products} keyed={(product) => product.id}>
              {(product) => <RackBottle product={product()} />}
            </For>
          </ul>
        </div>
      </section>
    </Show>
  );
}

const SAY = "mt-2 max-w-[26ch] text-md font-medium";

export function HomeJourney(props: { traveller: HomeProducts["traveller"] }) {
  const bottle = () => CUT_OUTS.get(props.traveller?.slug ?? "");

  return (
    <section class="pin journey" aria-label="Бараа яаж ирдэг вэ">
      <div class="stage weave bg-sky">
        <div class="dusk moves" />
        <div class="town moves">
          <Art name="ub" width={1000} height={400} />
        </div>
        <div class="usa moves">
          <Art name="america" width={780} height={1170} />
        </div>
        <div class="cloud moves">
          <Art name="cl1" width={320} height={193} />
        </div>
        <div class="cloud moves">
          <Art name="cl3" width={320} height={206} />
        </div>
        <div class="crate moves">
          <Art name="bagopen" width={420} height={452} />
          <Show when={bottle()}>
            {(art) => <Art {...art()} folder="print" class="inside moves" />}
          </Show>
          <div class="front">
            <Art name="bagopen" width={420} height={452} />
          </div>
        </div>
        <div class="hopper moves">
          <Show when={bottle()}>{(art) => <Art {...art()} folder="print" />}</Show>
        </div>
        <div class="lifted moves">
          <Art name="bagshut" width={320} height={257} />
        </div>
        <div class="plane moves">
          <Art name="plane" width={460} height={421} />
        </div>
        <div class="lowered moves">
          <Art name="bagshut" width={320} height={257} />
        </div>
        <div class="route flex items-center gap-2.5 font-black" aria-hidden="true">
          <span>АНУ</span>
          <svg
            class="h-6.5 flex-1 overflow-visible"
            viewBox="0 0 100 20"
            preserveAspectRatio="none"
          >
            <path d="M0 16Q50-8 100 16" />
            <path class="moves" d="M0 16Q50-8 100 16" />
          </svg>
          <span>УБ</span>
        </div>
        <div class="say say1 moves">
          <Heading size="display">Америкаас авна.</Heading>
          <p class={SAY}>Брэндийн савлагаагаар нь авдаг.</p>
        </div>
        <div class="say say2 moves">
          <Heading size="display">Монгол руу ирнэ.</Heading>
          <p class={SAY}>Манай агуулахад буусны дараа сайтад гарна.</p>
        </div>
        <div class="say say3 moves">
          <Heading size="display">Таны гарт очно.</Heading>
          <p class={SAY}>Улаанбаатарт хүргэнэ. Орон нутаг руу унаанд өгнө.</p>
        </div>
      </div>
    </section>
  );
}

const PAIR_TURNS = [
  "-rotate-5 group-hover:-translate-x-2 group-hover:-rotate-12",
  "rotate-6 group-hover:translate-x-2 group-hover:rotate-12",
] as const;

export function HomePairs(props: { pairs: HomeProducts["pairs"] }) {
  return (
    <Show when={props.pairs.length > 0}>
      <section class="gingham pt-11 pb-14">
        <div class="mx-auto max-w-shell px-4">
          <Heading size="display">Хоёрын нэг</Heading>
        </div>
        <div class="no-scrollbar flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 py-4.5 md:justify-center">
          <For each={props.pairs} keyed={false}>
            {(pair, index) => (
              <a
                class={[
                  "group weave w-[min(84vw,390px)] flex-none snap-start px-5.5 pt-5 pb-6 shadow-lift transition-transform duration-300 ease-spring hover:-rotate-1",
                  scrap(index + 1),
                ]}
                href={pair().href}
              >
                <div class="flex h-55 items-end justify-center">
                  <For each={pair().products} keyed={false}>
                    {(product, side) => (
                      <span
                        class={[
                          "flex h-51 transition-transform duration-300 ease-spring",
                          PAIR_TURNS[side],
                        ]}
                      >
                        <Bottle product={product()} />
                      </span>
                    )}
                  </For>
                </div>
                <Heading as="h3" class="mt-4">
                  {pair().title}
                </Heading>
                <p class="mt-2 text-md">{pair().text}</p>
                <span class="mt-3 inline-block font-bold text-accent underline decoration-dashed decoration-2 underline-offset-4">
                  Харьцуулах
                </span>
              </a>
            )}
          </For>
        </div>
      </section>
    </Show>
  );
}

function Question(props: { index: number; title: string; children: JSX.Element }) {
  return (
    <details
      class={[
        "group weave stitched mt-3 rounded-cloth shadow-lift outline-ink/25",
        scrap(props.index),
      ]}
    >
      <summary class="flex min-h-15 list-none items-center justify-between gap-3 px-4.5 py-2 text-md font-bold tracking-tight">
        {props.title}
        <span
          aria-hidden="true"
          class="text-3xl leading-none text-accent transition-transform duration-300 ease-spring group-open:rotate-45"
        >
          +
        </span>
      </summary>
      <p class="px-4.5 pb-4.5 text-md leading-normal">{props.children}</p>
    </details>
  );
}

export function HomeQuestions(props: { config: StoreCatalog["storeConfig"] }) {
  const cutoff = () => formatCutoffTime(props.config);

  return (
    <section class="mx-auto mt-14 max-w-3xl px-4">
      <Heading size="display" class="mb-5">
        Хүргэлт, төлбөр
      </Heading>
      <Question index={0} title="Хэзээ хүргэх вэ?">
        {cutoff()}-аас өмнө төлбөл өнөөдөр, дараа нь төлбөл маргааш хүргэлтэд гарна. Хүргэлт{" "}
        {money(props.config.deliveryFee)}.
      </Question>
      <Question index={1} title="Орон нутаг руу явуулах уу?">
        Явуулна. Замын унаанд өгч, жолоочийн дугаарыг SMS-ээр илгээнэ. Унааны зардлыг та төлнө.
      </Question>
      <Question index={2} title="Яаж төлөх вэ?">
        Хаан банкны данс руу шилжүүлэх эсвэл QPay-ээр төлнө. Төлбөр орсны дараа хүргэнэ.
      </Question>
      <Question index={3} title="Олныг авбал хямдрах уу?">
        Нэг барааг 2 ширхэг авбал {props.config.bundle2DiscountPct}%, 3-аас дээш авбал{" "}
        {props.config.bundle3DiscountPct}% хямдарна.
      </Question>
      <TextLink class="mt-5 inline-block" href="/faq">
        Бусад асуулт
      </TextLink>
    </section>
  );
}
