import type { ProductForm, StoreProductCard } from "@amerik/contracts";

import { productStockState } from "./store-format";

const SAME_INGREDIENT = new Map([
  ["Vitamin D3 + K2 MK-7", "Vitamin D3 + K2"],
  ["Vitamin B12 (Methylcobalamin)", "Vitamin B12 Methylcobalamin"],
  ["Glucosamine Chondroitin & MSM", "Glucosamine Chondroitin MSM"],
  ["Lutein + Zeaxanthin", "Lutein Zeaxanthin"],
  ["Niacinamide (Vitamin B3)", "Niacinamide"],
  ["Selenium (L-Selenomethionine)", "Selenium"],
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

export const ingredientOf = (product: StoreProductCard) =>
  SAME_INGREDIENT.get(product.line) ?? product.line;

export const strengths = (product: StoreProductCard) =>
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

  const gaps = first.map((entry, i) =>
    Math.abs(Math.log(entry.amount / (second[i]?.amount ?? Number.NaN))),
  );

  return a.potency === b.potency ? 0 : comparable ? Math.max(...gaps) : Number.POSITIVE_INFINITY;
};

export const closestInStock = (
  product: StoreProductCard,
  products: ReadonlyArray<StoreProductCard>,
) => {
  const gap = (other: StoreProductCard) => strengthGap(product, other);
  const isBlend = product.line.includes("Complex");

  return products
    .filter(
      (other) =>
        !isBlend &&
        other.id !== product.id &&
        productStockState(other.stock) !== "out" &&
        TAKEN_AS[other.form] === TAKEN_AS[product.form] &&
        ingredientOf(other) === ingredientOf(product) &&
        (product.potency !== null || other.brandId === product.brandId) &&
        gap(other) <= Math.log(MAX_STRENGTH_RATIO),
    )
    .toSorted((a, b) => gap(a) - gap(b) || b.sold30 - a.sold30 || a.price - b.price)
    .at(0);
};
