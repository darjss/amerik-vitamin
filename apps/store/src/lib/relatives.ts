import type { ProductForm, StoreProductCard } from "@amerik/contracts";

const STRENGTH_OR_COUNT =
  /-\d+(?:-\d+)*-(?:mg|mcg|iu|g|ml|fu|spu|gdu|billion|1-ratio|capsules|softgels|tablets|chewable|gummies|lozenges|drops)(?:-|$).*$/u;

const SAME_INGREDIENT = new Map([
  ["vitamin-d3-k2-mk", "vitamin-d3-k2"],
  ["psyllium-husk-fiber", "psyllium-husk"],
  ["nac-n-acetyl-cysteine", "nac"],
  ["selenium-l-selenomethionine", "selenium"],
  ["dim-diindolylmethane", "dim"],
  ["berberine-ceylon-cinnamon", "berberine-with-ceylon-cinnamon"],
]);

const TAKEN_AS = {
  capsule: "swallow",
  softgel: "swallow",
  tablet: "swallow",
  chewable: "chew",
  gummy: "chew",
  lozenge: "lozenge",
  powder: "powder",
  liquid: "liquid",
  drops: "drops",
  other: "other",
} as const satisfies Record<ProductForm, string>;

const MAX_STRENGTH_RATIO = 2.5;

export const ingredientOf = (product: StoreProductCard) => {
  const name = product.slug.slice(product.brandSlug.length + 1).replace(STRENGTH_OR_COUNT, "");

  return SAME_INGREDIENT.get(name) ?? name;
};

const strengths = (product: StoreProductCard) =>
  (product.potency ?? "").split("/").map((part) => {
    const text = part.trim();

    return {
      amount: Number.parseFloat(text.replaceAll(",", "")),
      unit: text.replace(/^[\d.,\s]+/u, "").toLowerCase(),
    };
  });

const strengthGap = (a: StoreProductCard, b: StoreProductCard) => {
  const [first, second] = [strengths(a), strengths(b)];

  const comparable =
    first.length === second.length && first.every((entry, i) => entry.unit === second[i]?.unit);

  const ratio = (first[0]?.amount ?? 0) / (second[0]?.amount ?? 0);

  return comparable
    ? a.potency === b.potency
      ? 0
      : Math.abs(Math.log(ratio))
    : Number.POSITIVE_INFINITY;
};

export const closestInStock = (
  product: StoreProductCard,
  products: ReadonlyArray<StoreProductCard>,
) => {
  const gap = (other: StoreProductCard) => strengthGap(product, other);

  return products
    .filter(
      (other) =>
        other.id !== product.id &&
        other.stock !== 0 &&
        TAKEN_AS[other.form] === TAKEN_AS[product.form] &&
        ingredientOf(other) === ingredientOf(product) &&
        (product.potency !== null || other.brandId === product.brandId) &&
        gap(other) <= Math.log(MAX_STRENGTH_RATIO),
    )
    .toSorted((a, b) => gap(a) - gap(b) || b.sold30 - a.sold30 || a.price - b.price)
    .at(0);
};
