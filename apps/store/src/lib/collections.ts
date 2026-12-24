import type { StoreProductCard } from "@amerik/contracts";
import * as Match from "effect/Match";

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

export const COLLECTION_NAMES = new Map([
  ["all", "Бүх бараа"],
  ["adult", "Насанд хүрэгчдэд"],
  ["daily", "Витамин"],
  ["immunity", "C, D, цайр"],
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

export const inCollection = (product: StoreProductCard, slug: string) => {
  const kids = product.categorySlug === "kids";
  const line = product.slug.slice(product.brandSlug.length + 1);

  return Match.value(slug).pipe(
    Match.when("all", () => true),
    Match.when("adult", () => !kids),
    Match.when("daily", () => product.categorySlug === "vitamins"),
    Match.when(
      "immunity",
      () => !kids && /^(?:vitamin-(?:c|d3)|liposomal-vitamin-c|zinc)-/u.test(line),
    ),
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
    Match.orElse(() => product.categorySlug === slug),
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
