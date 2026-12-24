import type { StoreCatalog, StoreProductCard } from "@amerik/contracts";
import { money } from "@amerik/sdk/format";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";

import { Art } from "../components/Art";
import { SearchForm } from "../components/SearchForm";
import { toCartProductSeed } from "../lib/cart";
import { inCollection, POPULAR_SLUGS, potencyNumber, siblingCollection } from "../lib/collections";
import { KIND_LINKS } from "../lib/navigation";
import { countText, formatCutoffTime, productStockState, supply } from "../lib/store-format";
import { StaticBottleImage } from "./frame-helpers";
import { TextLink } from "../ui/Button";
import { scrap } from "../ui/Form";
import { PhotoPatch } from "../ui/Photo";
import { Heading } from "../ui/Text";

const SIDE_BOTTLE = "h-[min(46vw,clamp(230px,17.5vw,300px))] w-auto max-w-none drop-shadow-cut";

const HERO_BOTTLES = [
  {
    slug: "naturebell-magnesium-glycinate-500-mg-240-capsules",
    art: "glycinate",
    width: 251,
    height: 470,
    class: SIDE_BOTTLE,
  },
  {
    slug: "micro-ingredients-vitamin-d3-k2-5-000-iu-100-mcg-300-softgels-in-coconut-oil",
    art: "pouch",
    width: 353,
    height: 490,
    class: "h-[min(50vw,clamp(250px,21vw,360px))] w-auto max-w-none drop-shadow-cut",
  },
  {
    slug: "micro-ingredients-omega-3-fish-oil-4-200-mg-1-200-mg-900-mg-240-softgels-lemon-flavor",
    art: "fish",
    width: 340,
    height: 463,
    class: SIDE_BOTTLE,
  },
] as const;

function HeroBottle(props: { bottle: (typeof HERO_BOTTLES)[number]; product: StoreProductCard }) {
  return (
    <a href={`/p/${props.product.slug}`} preload="viewport" class="group relative">
      <span
        data-photo="hero"
        class="block transition-transform duration-300 ease-spring group-hover:-translate-y-3"
      >
        <Art
          folder="print"
          name={props.bottle.art}
          width={props.bottle.width}
          height={props.bottle.height}
          alt={props.product.nameMn}
          priority
          class={props.bottle.class}
        />
      </span>
      <span class="absolute inset-x-0 -bottom-5 text-center">
        <b class="weave stitched inline-block -rotate-2 rounded-cloth bg-surface px-3 py-2 text-md leading-none font-black tracking-tight shadow-lift outline-accent/30 transition-transform duration-300 ease-spring group-hover:rotate-12 group-odd:rotate-3">
          {productStockState(props.product.stock) === "out"
            ? "Дууссан"
            : money(props.product.price)}
        </b>
      </span>
    </a>
  );
}

const GOOD_VALUE = 1.5;

const isGoodValue = (product: StoreProductCard, products: ReadonlyArray<StoreProductCard>) => {
  const { perDay } = supply(product);

  return products
    .filter(
      (other) =>
        other.stock !== 0 &&
        other.line === product.line &&
        other.potency === product.potency &&
        other.form === product.form,
    )
    .every((twin) => (perDay ?? 0) <= (supply(twin).perDay ?? Infinity) * GOOD_VALUE);
};

const byDayPrice = (products: ReadonlyArray<StoreProductCard>) =>
  products.toSorted(
    (a, b) => (supply(a).perDay ?? Infinity) - (supply(b).perDay ?? Infinity) || a.price - b.price,
  );

export const homeShelf = (products: ReadonlyArray<StoreProductCard>) => {
  const inStock = products.filter((product) => product.stock !== 0);

  const popular = POPULAR_SLUGS.flatMap(
    (slug) => inStock.find((p) => p.slug === slug) ?? [],
  ).filter((product) => isGoodValue(product, inStock));

  const kinds = new Set(popular.map(siblingCollection));

  const cheapestOfOtherKinds = byDayPrice(inStock).filter((product) => {
    const kind = siblingCollection(product);
    const isNew = kind !== undefined && !kinds.has(kind);
    kinds.add(kind);

    return isNew;
  });

  return [...new Set([...byDayPrice(popular), ...cheapestOfOtherKinds, ...inStock])].slice(0, 8);
};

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
          priority
          class="mx-auto h-auto w-[min(74vw,400px)] -rotate-2 md:w-[clamp(300px,25vw,400px)] drop-shadow-cut"
        />
      </h1>
      <button
        type="button"
        class="hero-sun absolute top-[32%] right-[max(3%,calc(50%-360px))] z-2 w-28 animate-bob md:top-[16%] md:w-40"
        data-jump=""
        aria-label="Нар"
      >
        <Art name="s1" width={230} height={231} priority />
      </button>
      <div class="absolute inset-x-0 bottom-8.5 z-2 flex items-end justify-center">
        <For each={HERO_BOTTLES} keyed={false}>
          {(bottle) => (
            <Show when={props.products.find((product) => product.slug === bottle().slug)}>
              {(product) => <HeroBottle bottle={bottle()} product={product()} />}
            </Show>
          )}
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
                    name={kind().art}
                    width={kind().width}
                    height={kind().height}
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

const lineupProducts = (products: ReadonlyArray<StoreProductCard>) =>
  products
    .filter(
      (product) =>
        product.stock !== 0 && product.form === "softgel" && inCollection(product, "vitamin-d"),
    )
    .toSorted((a, b) => potencyNumber(a) - potencyNumber(b) || a.price - b.price)
    .slice(0, 8);

export function HomeLineup(props: { products: ReadonlyArray<StoreProductCard> }) {
  const bottles = () => lineupProducts(props.products);

  return (
    <Show when={bottles().length > 2}>
      <section class="pin lineup mt-14" style={{ "--n": String(bottles().length) }}>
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
            <For each={bottles()} keyed={(product) => product.id}>
              {(product) => <RackBottle product={product()} />}
            </For>
          </ul>
        </div>
      </section>
    </Show>
  );
}

const SAY = "mt-2 max-w-[26ch] text-md font-medium";

export function HomeJourney() {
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
          <Art folder="print" name="d3" width={275} height={490} class="inside moves" />
          <div class="front">
            <Art name="bagopen" width={420} height={452} />
          </div>
        </div>
        <div class="hopper moves">
          <Art folder="print" name="d3" width={275} height={490} />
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

const PAIRS = [
  {
    href: "/c/d3-pair",
    title: "5,000 уу, 10,000 уу?",
    text: "Naturebell Д3 + К2. Хоёулаа 240 ширхэгтэй.",
    a: "d3",
    b: "double",
  },
  {
    href: "/c/magnesium",
    title: "Глицинат уу, комплекс уу?",
    text: "Нэг нь ганц төрлийн магни, нөгөө нь хэд хэд нийлсэн.",
    a: "glycinate",
    b: "complex",
  },
  {
    href: "/c/omega-pair",
    title: "Загас уу, крилл үү?",
    text: "Омега-3-ын хоёр эх үүсвэр. Хоёулаа 240 ширхэгтэй.",
    a: "fish",
    b: "krill",
  },
] as const;

export function HomePairs() {
  return (
    <section class="gingham pt-11 pb-14">
      <div class="mx-auto max-w-shell px-4">
        <Heading size="display">Хоёрын нэг</Heading>
      </div>
      <div class="no-scrollbar flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 py-4.5 md:justify-center">
        <For each={PAIRS} keyed={false}>
          {(pair, index) => (
            <a
              class={[
                "group weave w-[min(84vw,390px)] flex-none snap-start px-5.5 pt-5 pb-6 shadow-lift transition-transform duration-300 ease-spring hover:-rotate-1",
                scrap(index + 1),
              ]}
              href={pair().href}
            >
              <div class="flex h-55 items-end justify-center">
                <Art
                  folder="print"
                  name={pair().a}
                  width={290}
                  height={490}
                  class="h-51 w-auto max-w-37 -rotate-5 object-contain drop-shadow-cut transition-transform duration-300 ease-spring group-hover:-translate-x-2 group-hover:-rotate-12"
                />
                <Art
                  folder="print"
                  name={pair().b}
                  width={290}
                  height={490}
                  class="h-51 w-auto max-w-37 rotate-6 object-contain drop-shadow-cut transition-transform duration-300 ease-spring group-hover:translate-x-2 group-hover:rotate-12"
                />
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
