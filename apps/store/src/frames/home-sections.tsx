import type { StoreCatalog, StoreProductCard } from "@amerik/contracts";
import { money } from "@amerik/sdk/format";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";

import { Art } from "../components/Art";
import { SearchForm } from "../components/SearchForm";
import { toCartProductSeed } from "../lib/cart";
import { inCollection, potencyNumber } from "../lib/collections";
import { KIND_LINKS } from "../lib/navigation";
import { countText, formatCutoffTime, supply } from "../lib/store-format";
import { StaticBottleImage } from "./frame-helpers";

export function HomeHero() {
  return (
    <section class="hero" aria-label="Amerik Vitamin">
      <Art name="quilt" width={780} height={1170} class="quilt" priority />
      <h1>
        <Art name="patch" width={520} height={296} alt="Amerik Vitamin" eager />
      </h1>
      <button type="button" class="hero-sun" data-jump="" aria-label="Нар">
        <Art name="s1" width={230} height={231} eager />
      </button>
      <div class="stand">
        <Art folder="print" name="glycinate" width={251} height={470} eager />
        <Art folder="print" name="d3" width={275} height={490} eager />
        <Art folder="print" name="fish" width={290} height={490} eager />
      </div>
    </section>
  );
}

export function HomeKinds(props: { help: JSX.Element }) {
  return (
    <section class="torn shell pt-6">
      <h2 class="big">Юу авах вэ?</h2>
      <div class="mt-5 grid gap-5 lg:grid-cols-[1fr_620px] lg:items-center lg:gap-10">
        <div class="space-y-4">
          <SearchForm field="home-search" />
          {props.help}
        </div>
        <nav class="kinds" aria-label="Түгээмэл ангилал">
          <For each={KIND_LINKS} keyed={false}>
            {(kind) => (
              <a href={kind().href}>
                <Art name={kind().art} width={kind().width} height={kind().height} eager />
                {kind().label}
              </a>
            )}
          </For>
        </nav>
      </div>
    </section>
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
    <div class="band">
      <p>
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
    <li data-hop="">
      <a href={`/p/${props.product.slug}`}>
        <span class="iu">
          {(props.product.potency ?? "").split(" ")[0]}
          <small>IU</small>
        </span>
        <span class="shot">
          <StaticBottleImage
            src={props.product.images[0]}
            alt={props.product.nameMn}
            width={240}
            class="mul"
          />
        </span>
        <dl>
          <dt class="font-bold">{props.product.brandName}</dt>
          <dd>
            {countText(props.product)}
            <Show when={amounts().days}>{(days) => <>, {days()} хоног</>}</Show>
          </dd>
          <dd>
            <b>{money(props.product.price)}</b>
          </dd>
          <Show when={amounts().perDay}>{(perDay) => <dd>Өдөрт {money(perDay())}</dd>}</Show>
        </dl>
      </a>
      <button
        type="button"
        class="plus"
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
        <div class="stage">
          <div class="stage-copy">
            <h2 class="big">Аль Д3-ыг авах вэ?</h2>
            <p>Нэг удаагийн хэмжээнд орсон IU, ширхэг, үнээр нь эгнүүлэв.</p>
            <a class="stitch mt-2 inline-block" href="/c/vitamin-d">
              Бүх Д3-ыг харах
            </a>
          </div>
          <ul class="rack moves no-scrollbar">
            <For each={bottles()} keyed={(product) => product.id}>
              {(product) => <RackBottle product={product()} />}
            </For>
          </ul>
        </div>
      </section>
    </Show>
  );
}

export function HomeJourney() {
  return (
    <section class="pin journey" aria-label="Бараа яаж ирдэг вэ">
      <div class="stage">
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
        <div class="route" aria-hidden="true">
          <span>АНУ</span>
          <svg viewBox="0 0 100 20" preserveAspectRatio="none">
            <path d="M0 16Q50-8 100 16" />
            <path class="moves" d="M0 16Q50-8 100 16" />
          </svg>
          <span>УБ</span>
        </div>
        <div class="say say1 moves">
          <h2 class="big">Америкаас авна.</h2>
          <p>Брэндийн савлагаагаар нь авдаг.</p>
        </div>
        <div class="say say2 moves">
          <h2 class="big">Монгол руу ирнэ.</h2>
          <p>Манай агуулахад буусны дараа сайтад гарна.</p>
        </div>
        <div class="say say3 moves">
          <h2 class="big">Таны гарт очно.</h2>
          <p>Улаанбаатарт хүргэнэ. Орон нутаг руу унаанд өгнө.</p>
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
    <section class="pairs">
      <div class="shell">
        <h2 class="big">Хоёрын нэг</h2>
      </div>
      <div class="pairs-row no-scrollbar">
        <For each={PAIRS} keyed={false}>
          {(pair) => (
            <a class="pair-card" href={pair().href}>
              <div>
                <Art folder="print" name={pair().a} width={290} height={490} />
                <Art folder="print" name={pair().b} width={290} height={490} />
              </div>
              <h3 class="mid mt-4">{pair().title}</h3>
              <p class="mt-2 text-[16px]">{pair().text}</p>
              <span class="stitch mt-3 inline-block">Харьцуулах</span>
            </a>
          )}
        </For>
      </div>
    </section>
  );
}

export function HomeQuestions(props: { config: StoreCatalog["storeConfig"] }) {
  const cutoff = () => formatCutoffTime(props.config);

  return (
    <section class="shell mt-14 max-w-3xl">
      <h2 class="big mb-5">Хүргэлт, төлбөр</h2>
      <details class="ask">
        <summary>Хэзээ хүргэх вэ?</summary>
        <p>
          {cutoff()}-аас өмнө төлбөл өнөөдөр, дараа нь төлбөл маргааш хүргэлтэд гарна. Хүргэлт{" "}
          {money(props.config.deliveryFee)}.
        </p>
      </details>
      <details class="ask">
        <summary>Орон нутаг руу явуулах уу?</summary>
        <p>
          Явуулна. Замын унаанд өгч, жолоочийн дугаарыг SMS-ээр илгээнэ. Унааны зардлыг та төлнө.
        </p>
      </details>
      <details class="ask">
        <summary>Яаж төлөх вэ?</summary>
        <p>Хаан банкны данс руу шилжүүлэх эсвэл QPay-ээр төлнө. Төлбөр орсны дараа хүргэнэ.</p>
      </details>
      <details class="ask">
        <summary>Олныг авбал хямдрах уу?</summary>
        <p>
          Нэг барааг 2 ширхэг авбал {props.config.bundle2DiscountPct}%, 3-аас дээш авбал{" "}
          {props.config.bundle3DiscountPct}% хямдарна.
        </p>
      </details>
      <a class="stitch mt-5 inline-block" href="/faq">
        Бусад асуулт
      </a>
    </section>
  );
}
