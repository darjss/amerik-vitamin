import type { StoreCatalog, StoreProductCard } from "@amerik/contracts";
import * as Match from "effect/Match";

import type { PocketArt } from "./navigation";
import { strengths } from "./relatives";
import { productStockState, supply } from "./store-format";

const d3 = "naturebell-vitamin-d3-k2-5-000-iu-100-mcg-240-softgels-in-coconut-oil";

const double = "naturebell-vitamin-d3-k2-10-000-iu-200-mcg-240-softgels-in-coconut-oil";

const pouch = "micro-ingredients-vitamin-d3-k2-5-000-iu-100-mcg-300-softgels-in-coconut-oil";

const fish =
  "micro-ingredients-omega-3-fish-oil-4-200-mg-1-200-mg-900-mg-240-softgels-lemon-flavor";

const krill = "naturebell-antarctic-krill-oil-2-000-mg-240-softgels-vanilla-flavor";

export const POPULAR_SLUGS = [
  d3,
  "naturebell-magnesium-glycinate-500-mg-240-capsules",
  fish,
  "micro-ingredients-vitamin-b12-methylcobalamin-5-000-mcg-240-chewable-tablets-strawberry-flavor",
  "naturebell-magnesium-complex-500-mg-300-capsules",
  krill,
  pouch,
  "micro-ingredients-liposomal-vitamin-c-2-500-mg-240-capsules",
] as const;

type ShelfKind = { readonly name: string; readonly line: string; readonly members: RegExp };

type Shelf = {
  readonly slug: string;
  readonly name: string;
  readonly line: string;
  readonly members?: RegExp;
  readonly kinds?: ReadonlyArray<ShelfKind>;
  readonly iu?: number;
  readonly art?: PocketArt;
};

export const GOALS: ReadonlyArray<Shelf> = [
  {
    slug: "sleep",
    name: "Нойр",
    line: "Магнийн глицинат, теанин, мелатонин",
    kinds: [
      {
        name: "Магнийн глицинат",
        line: "Глицинтэй нийлсэн, ходоодонд зөөлөн магни.",
        members: /magnesium-(?:lysinate-)?glycinate/u,
      },
      {
        name: "Теанин ба 5-HTP",
        line: "Теанин нь цайны навчинд байдаг амин хүчил.",
        members: /theanine/u,
      },
      {
        name: "Мелатонин",
        line: "Орой болоход биед ялгардаг даавар.",
        members: /melatonin/u,
      },
      {
        name: "Глицин ба апигенин",
        line: "Амин хүчил ба ургамлын бодис.",
        members: /^glycine-|apigenin/u,
      },
      {
        name: "Ашваганда",
        line: "Тайвширч амрахад хэрэглэдэг ургамал.",
        members: /ashwagandha/u,
      },
    ],
    art: { name: "s4", width: 230, height: 220 },
  },
  {
    slug: "immunity",
    name: "Дархлаа",
    line: "Д3, С аминдэм, цайр, мөөг",
    kinds: [
      {
        name: "Д3, Д3 + К2",
        line: "Наранд бага гарах үед дутах нь элбэг.",
        members: /^vitamin-d3-/u,
      },
      {
        name: "С аминдэм",
        line: "Капсул, нунтаг, зажилдаг хэлбэртэй.",
        members: /^(?:liposomal-)?vitamin-c-/u,
      },
      {
        name: "Цайр",
        line: "Кверцетин, С аминдэмтэй нийлсэн нь ч бий.",
        members: /^zinc-/u,
      },
      {
        name: "Мөөг ба уураг сүү",
        line: "Капсул болон нунтаг хэлбэртэй.",
        members: /mushroom|colostrum/u,
      },
    ],
    art: { name: "p4", width: 132, height: 129 },
  },
  {
    slug: "gut",
    name: "Гэдэс",
    line: "Эслэг, пробиотик, фермент",
    kinds: [
      {
        name: "Эслэг",
        line: "Ус сайн ууж хэрэглэнэ.",
        members: /psyllium|glucomannan|inulin/u,
      },
      {
        name: "Пробиотик",
        line: "Гэдсэнд амьдардаг сайн бактери.",
        members: /probiotics/u,
      },
      {
        name: "Фермент",
        line: "Хоолыг задлахад оролцдог.",
        members: /(?:digestive|super)-enzymes|^bromelain/u,
      },
      {
        name: "Ходоодонд",
        line: "Чихэр өвс, цайрын карнозин, уураг сүү.",
        members: /licorice|pepzin|colostrum/u,
      },
    ],
  },
  {
    slug: "joints",
    name: "Үе мөч",
    line: "Глюкозамин, коллаген, шар үндэс",
    kinds: [
      {
        name: "Глюкозамин, хондроитин",
        line: "Мөгөөрсөнд байдаг бодисууд.",
        members: /^glucosamine-/u,
      },
      {
        name: "Коллаген, гиалуроны хүчил",
        line: "Холбогч эдийн уураг ба чийг барьдаг бодис.",
        members: /collagen|^hyaluronic-acid-/u,
      },
      {
        name: "Шар үндэс",
        line: "Идэвхтэй бодис нь куркумин.",
        members: /^turmeric-/u,
      },
    ],
  },
  {
    slug: "women",
    name: "Эмэгтэй",
    line: "Инозитол, DIM, цангис жимс",
    kinds: [
      {
        name: "Инозитол",
        line: "Мио ба D-хиро гэсэн хоёр хэлбэртэй.",
        members: /inositol/u,
      },
      {
        name: "DIM, үдшийн примула",
        line: "Ургамлын гаралтай.",
        members: /^dim-|evening-primrose/u,
      },
      {
        name: "Цангис жимс",
        line: "D-манноз, ацеролатай нь бий.",
        members: /cranberry/u,
      },
      {
        name: "Фолат, пробиотик",
        line: "B9 аминдэм ба сайн бактери.",
        members: /folate|women-s/u,
      },
    ],
  },
  {
    slug: "kids",
    name: "Хүүхдэд",
    line: "Омега-3, дуслын Д3",
    art: { name: "p1", width: 132, height: 83 },
  },
  {
    slug: "energy",
    name: "Эрч хүч",
    line: "B12, CoQ10, карнитин, креатин",
    kinds: [
      {
        name: "B аминдэм",
        line: "Хоолыг энерги болгоход оролцдог.",
        members: /b12-|b-complex/u,
      },
      {
        name: "CoQ10",
        line: "Убихинол нь CoQ10-ын нэг хэлбэр.",
        members: /^(?:coq10|ubiquinol|pqq)-/u,
      },
      {
        name: "Карнитин, креатин",
        line: "Булчинд байдаг бодисууд.",
        members: /carnitine|creatine/u,
      },
    ],
    art: { name: "p5", width: 132, height: 188 },
  },
  {
    slug: "heart",
    name: "Зүрх",
    line: "Омега-3, CoQ10, наттокиназа",
    kinds: [
      {
        name: "Омега-3",
        line: "Загас ба криллийн тос.",
        members: /^(?!coq10).*(?:krill|omega)/u,
      },
      {
        name: "CoQ10",
        line: "Убихинол нь CoQ10-ын нэг хэлбэр.",
        members: /^(?:coq10|ubiquinol|pqq-with-coq10)-/u,
      },
      {
        name: "Наттокиназа, люмброкиназа",
        line: "Цус шингэлэх эм ууж байвал эмчээсээ асуугаарай.",
        members: /nattokinase|lumbrokinase/u,
      },
      {
        name: "Бергамот",
        line: "Цитрус жимсний ханд.",
        members: /bergamot/u,
      },
    ],
  },
  {
    slug: "brain",
    name: "Тархи",
    line: "Гинкго, холин, магнийн L-треонат",
    kinds: [
      {
        name: "Холин",
        line: "Цитиколин нь холины нэг хэлбэр.",
        members: /choline/u,
      },
      {
        name: "Гинкго, L-треонат, карнитин",
        line: "Ургамал, магни, амин хүчил.",
        members: /ginkgo|l-threonate|acetyl-l-carnitine/u,
      },
    ],
  },
  {
    slug: "liver",
    name: "Элэг",
    line: "Сүүн өргөст, TUDCA, NAC",
    kinds: [
      {
        name: "TUDCA",
        line: "Цөсний хүчлийн нэг хэлбэр.",
        members: /tudca/u,
      },
      {
        name: "Сүүн өргөст",
        line: "Идэвхтэй бодис нь силимарин.",
        members: /milk-thistle|liver-cleanse/u,
      },
      {
        name: "NAC, глутатион",
        line: "Бие NAC-аас глутатион үүсгэдэг.",
        members: /^nac-|glutathione/u,
      },
    ],
  },
  {
    slug: "skin",
    name: "Арьс, үс",
    line: "Коллаген, биотин, гиалуроны хүчил",
    kinds: [
      {
        name: "Коллаген, гиалуроны хүчил",
        line: "Арьсанд байдаг уураг ба чийг барьдаг бодис.",
        members: /collagen|^hyaluronic-acid-/u,
      },
      {
        name: "Биотин",
        line: "B7 аминдэм.",
        members: /biotin|hair-skin-nails/u,
      },
    ],
  },
  {
    slug: "herbal",
    name: "Ургамлын ханд",
    line: "Ашваганда, орегано, берберин",
  },
];

export const MAGNESIUM_TYPES: ReadonlyArray<Shelf> = [
  {
    slug: "magnesium-glycinate",
    name: "Магнийн глицинат",
    line: "Глицинтэй нийлсэн магни. Ходоодонд зөөлөн.",
    members: /magnesium-(?:lysinate-)?glycinate/u,
  },
  {
    slug: "magnesium-citrate",
    name: "Магнийн цитрат",
    line: "Нимбэгний хүчилтэй нийлсэн магни. Гэдэс сулруулж болно.",
    members: /magnesium-citrate/u,
  },
  {
    slug: "magnesium-complex",
    name: "Магнийн комплекс",
    line: "Хэд хэдэн төрлийн магни нэг дор.",
    members: /magnesium-complex/u,
  },
  {
    slug: "magnesium-taurate",
    name: "Магнийн таурат",
    line: "Тауринтай нийлсэн магни.",
    members: /magnesium-taurate/u,
  },
  {
    slug: "magnesium-malate",
    name: "Магнийн малат",
    line: "Алимны хүчилтэй нийлсэн магни.",
    members: /magnesium-malate/u,
  },
  {
    slug: "magnesium-l-threonate",
    name: "Магнийн L-треонат",
    line: "Треоны хүчилтэй нийлсэн магни.",
    members: /magnesium-l-threonate/u,
  },
];

const D3_STRENGTHS: ReadonlyArray<Shelf> = [
  {
    slug: "vitamin-d-1000",
    name: "Д3 1,000 IU",
    line: "Нэг удаагийн хэмжээнд 1,000 IU.",
    iu: 1_000,
  },
  {
    slug: "vitamin-d-2000",
    name: "Д3 2,000 IU",
    line: "Нэг удаагийн хэмжээнд 2,000 IU.",
    iu: 2_000,
  },
  {
    slug: "vitamin-d-5000",
    name: "Д3 5,000 IU",
    line: "Нэг удаагийн хэмжээнд 5,000 IU.",
    iu: 5_000,
  },
  {
    slug: "vitamin-d-10000",
    name: "Д3 10,000 IU",
    line: "Нэг удаагийн хэмжээнд 10,000 IU. Өндөр хэмжээ тул эмчээсээ асуугаарай.",
    iu: 10_000,
  },
];

const OMEGA_KINDS: ReadonlyArray<Shelf> = [
  {
    slug: "omega-fish",
    name: "Загасны тос",
    line: "Загаснаас гаргасан омега-3.",
    members: /^(?:omega-3-fish-oil|ultimate-omega)-/u,
  },
  {
    slug: "omega-krill",
    name: "Криллийн тос",
    line: "Далайн жижиг хавч криллээс гаргасан омега-3.",
    members: /krill/u,
  },
];

export const TYPE_ROWS = [
  {
    shelves: ["magnesium"],
    types: [
      { slug: "magnesium-glycinate", label: "Глицинат" },
      { slug: "magnesium-citrate", label: "Цитрат" },
      { slug: "magnesium-complex", label: "Комплекс" },
      { slug: "magnesium-taurate", label: "Таурат" },
      { slug: "magnesium-malate", label: "Малат" },
      { slug: "magnesium-l-threonate", label: "L-треонат" },
    ],
  },
  {
    shelves: ["vitamin-d"],
    types: [
      { slug: "vitamin-d-1000", label: "1,000 IU" },
      { slug: "vitamin-d-2000", label: "2,000 IU" },
      { slug: "vitamin-d-5000", label: "5,000 IU" },
      { slug: "vitamin-d-10000", label: "10,000 IU" },
      { slug: "kids-immunity", label: "Хүүхдийн" },
    ],
  },
  {
    shelves: ["omega", "omega-3"],
    types: [
      { slug: "omega-fish", label: "Загас" },
      { slug: "omega-krill", label: "Крилл" },
      { slug: "kids-omega", label: "Хүүхдийн" },
    ],
  },
] as const;

export const RULED_SHELVES = new Map(
  [...GOALS, ...MAGNESIUM_TYPES, ...D3_STRENGTHS, ...OMEGA_KINDS].map((shelf) => [
    shelf.slug,
    shelf,
  ]),
);

export const SHELF_SORTS = [
  { sort: undefined, label: "Онцлох нь" },
  { sort: "day", label: "Өдрийн үнээр" },
  { sort: "price", label: "Хямд нь" },
] as const;

export type ShelfSort = (typeof SHELF_SORTS)[number]["sort"];

const POPULARITY: ReadonlyMap<string, number> = new Map(
  POPULAR_SLUGS.map((slug, index) => [slug, index]),
);

const popularity = (product: StoreProductCard) =>
  POPULARITY.get(product.slug) ?? POPULAR_SLUGS.length;

const sortValue = (product: StoreProductCard, sort: ShelfSort) =>
  Match.value(sort).pipe(
    Match.when("price", () => product.price),
    Match.when("day", () => supply(product).perDay ?? Number.MAX_SAFE_INTEGER),
    Match.orElse(() => -product.sold30),
  );

const soldOut = (product: StoreProductCard) => Number(productStockState(product.stock) === "out");

export const sortShelf = (products: ReadonlyArray<StoreProductCard>, sort: ShelfSort) =>
  products.toSorted(
    (a, b) =>
      soldOut(a) - soldOut(b) ||
      sortValue(a, sort) - sortValue(b, sort) ||
      popularity(a) - popularity(b),
  );

export const COLLECTION_NAMES = new Map([
  ...[...RULED_SHELVES.values()].map((shelf) => [shelf.slug, shelf.name] as const),
  ["all", "Бүх бараа"],
  ["adult", "Насанд хүрэгчдэд"],
  ["daily", "Витамин"],
  ["vitamin-d", "Д3 + К2 аминдэм"],
  ["vitamin-c", "С аминдэм"],
  ["b12", "B12 аминдэм"],
  ["zinc", "Цайр"],
  ["kids-immunity", "Хүүхдийн Д3"],
  ["kids-omega", "Хүүхдийн омега-3"],
  ["collagen", "Коллаген"],
  ["magnesium", "Магни"],
  ["omega-3", "Омега-3"],
  ["d3-pair", "Д3 + К2: 5,000 ба 10,000 IU"],
  ["pack", "Д3 + К2: 240 ба 300 ширхэг"],
  ["omega-pair", "Омега-3: загас ба крилл"],
]);

const lineKey = (product: StoreProductCard) =>
  `${product.line.toLowerCase().replaceAll(/[^a-z0-9]+/gu, "-")}-`;

const firstKind = (product: StoreProductCard, kinds: ReadonlyArray<ShelfKind>) =>
  kinds.find((kind) => kind.members.test(lineKey(product)));

export const shelfKinds = (slug: string, products: ReadonlyArray<StoreProductCard>) => {
  const kinds = RULED_SHELVES.get(slug)?.kinds ?? [];

  return kinds
    .map((kind) => ({
      ...kind,
      products: products.filter((product) => firstKind(product, kinds) === kind),
    }))
    .filter((kind) => kind.products.length > 0);
};

export const inCollection = (product: StoreProductCard, slug: string): boolean => {
  const kids = product.categorySlug === "kids";
  const line = product.slug.slice(product.brandSlug.length + 1);

  return Match.value(slug).pipe(
    Match.when("all", () => true),
    Match.when("adult", () => !kids),
    Match.when("daily", () => product.categorySlug === "vitamins"),
    Match.when("vitamin-d", () => !kids && line.startsWith("vitamin-d3-")),
    Match.when("vitamin-c", () => !kids && /^(?:liposomal-)?vitamin-c-/u.test(line)),
    Match.when("b12", () => !kids && line.includes("b12-")),
    Match.when("zinc", () => !kids && /(?:^|-)zinc-/u.test(line)),
    Match.when("kids-immunity", () => kids && line.includes("d3-")),
    Match.when("kids-omega", () => kids && line.includes("omega-")),
    Match.when("magnesium", () => !kids && line.includes("magnesium-")),
    Match.when("collagen", () => !kids && line.includes("collagen-")),
    Match.when("omega-3", () => !kids && /^(?:antarctic-krill|omega-3|ultimate-omega)/u.test(line)),
    Match.when("d3-pair", () => product.slug === d3 || product.slug === double),
    Match.when("pack", () => product.slug === d3 || product.slug === pouch),
    Match.when("omega-pair", () => product.slug === fish || product.slug === krill),
    Match.orElse(() => {
      const { members, kinds, iu } = RULED_SHELVES.get(slug) ?? {};

      return iu
        ? inCollection(product, "vitamin-d") &&
            strengths(product).some((entry) => entry.unit === "iu" && entry.amount === iu)
        : members
          ? !kids && members.test(lineKey(product))
          : kinds
            ? !kids && firstKind(product, kinds) !== undefined
            : product.categorySlug === slug;
    }),
  );
};

const GOAL_NEEDS_PRODUCTS = 3;

export const filledGoals = (products: ReadonlyArray<StoreProductCard>) =>
  GOALS.filter(
    (goal) =>
      products.filter((product) => inCollection(product, goal.slug)).length >= GOAL_NEEDS_PRODUCTS,
  );

const HELPER_SHELVES = new Set(["adult", "d3-pair", "pack", "omega-pair"]);

export const shelvesBesideCategories = ({ categories, products }: StoreCatalog) => {
  const memberKey = (slug: string) =>
    products
      .filter((product) => inCollection(product, slug))
      .map((product) => product.id)
      .join();

  const repeats = new Set(["", ...categories.map((category) => memberKey(category.slug))]);

  return [...COLLECTION_NAMES.keys()].filter(
    (slug) => !HELPER_SHELVES.has(slug) && !repeats.has(memberKey(slug)),
  );
};

export const NO_SUCH_SHELF = "404";

export const ALL_BRANDS = "all";

const SIBLING_COLLECTIONS = [
  "vitamin-d",
  "magnesium",
  "omega-3",
  "vitamin-c",
  "b12",
  "zinc",
  "collagen",
] as const;

export const siblingCollection = (product: StoreProductCard) =>
  SIBLING_COLLECTIONS.find((slug) => inCollection(product, slug));

export const potencyNumber = (product: StoreProductCard) =>
  Number.parseInt((product.potency ?? "").replaceAll(",", ""), 10) || 0;
