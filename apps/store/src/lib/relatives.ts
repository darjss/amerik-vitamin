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

const FAMILIES = new Map([
  ["Vitamin D3", "Vitamin D3 + K2"],
  ["Liposomal Vitamin C", "Vitamin C"],
  ["Vitamin C with Bioflavonoids", "Vitamin C"],
  ["Ultimate Omega", "Omega-3 Fish Oil"],
  ["Zinc", "Zinc Picolinate"],
  ["Fully Active B12", "Vitamin B12 Methylcobalamin"],
  ["DIM+ Diindolylmethane", "DIM"],
  ["TUDCA with Ox Bile", "TUDCA"],
  ["NAC (N-Acetyl Cysteine)", "NAC"],
  ["NAC with Quercetin", "NAC"],
  ["Glucosamine Chondroitin MSM & Turmeric", "Glucosamine Chondroitin MSM"],
  ["Turmeric Curcumin + Ginger & Black Pepper Extract", "Turmeric Curcumin"],
  ["Ashwagandha Root", "Ashwagandha"],
  ["KSM-66 Ashwagandha Root Extract", "Ashwagandha"],
  ["Berberine with Ceylon Cinnamon & Turmeric", "Berberine + Ceylon Cinnamon"],
  ["Myo & D-Chiro Inositol", "Myo-Inositol + D-Chiro Inositol"],
  ["Myo & D-Chiro Inositol with MTHF Folate + Vitamin D3", "Myo-Inositol + D-Chiro Inositol"],
  ["Myo-Inositol + D-Chiro Inositol + Folate + Vitamin D3", "Myo-Inositol + D-Chiro Inositol"],
]);

export const familyOf = (product: StoreProductCard) => {
  const ingredient = ingredientOf(product);

  return FAMILIES.get(ingredient) ?? ingredient;
};

const STRENGTH_MEANINGS_DIFFER = new Set([
  "Magnesium Glycinate",
  "Magnesium Citrate",
  "Magnesium Complex",
  "Triple Magnesium Complex",
  "Glycine",
]);

const MAX_ROWS = 6;

const mainStrength = (product: StoreProductCard) => {
  const [first, ...others] = strengths(product);
  const statesOilWeight = familyOf(product) === "Omega-3 Fish Oil" && others.length === 2;

  return {
    unit: first?.unit ?? "",
    amount: statesOilWeight
      ? others.reduce((total, part) => total + part.amount, 0)
      : first?.amount || 0,
  };
};

const mainAmount = (product: StoreProductCard) => mainStrength(product).amount;

export const relativesOf = (
  product: StoreProductCard,
  products: ReadonlyArray<StoreProductCard>,
) => {
  const family = products.filter(
    (other) =>
      other.id !== product.id &&
      productStockState(other.stock) !== "out" &&
      !STRENGTH_MEANINGS_DIFFER.has(familyOf(product)) &&
      familyOf(other) === familyOf(product) &&
      mainStrength(other).unit === mainStrength(product).unit,
  );

  const sameStrength = (a: StoreProductCard, b: StoreProductCard) =>
    a.potency === b.potency && ingredientOf(a) === ingredientOf(b);

  const nearest = [
    product,
    ...family.toSorted(
      (a, b) =>
        Math.abs(mainAmount(a) - mainAmount(product)) -
          Math.abs(mainAmount(b) - mainAmount(product)) || a.price - b.price,
    ),
  ];

  const turn = (row: StoreProductCard) =>
    row.id === product.id
      ? 0
      : nearest.filter((other) => sameStrength(other, row)).indexOf(row) + 1;

  return nearest
    .toSorted((a, b) => turn(a) - turn(b))
    .slice(0, MAX_ROWS)
    .toSorted((a, b) => mainAmount(a) - mainAmount(b) || a.price - b.price);
};
