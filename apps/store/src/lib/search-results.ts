import type { ProductForm, StoreProductCard } from "@amerik/contracts";
import { money } from "@amerik/sdk/format";

import { toCartProductSeed } from "./cart";
import { GOALS, inCollection } from "./collections";
import { SHOP_LINKS } from "./navigation";
import { countText, formText, productStockState, stockLabel, supply } from "./store-format";

const ROWS = 6;

const FEWEST_FOR_A_BRAND = 3;

const SWALLOWED: ReadonlySet<ProductForm> = new Set(["softgel", "capsule", "tablet"]);

const STRENGTH = /(\d[\d,.]*)\s?(IU|mg|mcg)(?=\W|$)/u;

const strengthOf = (product: StoreProductCard) => {
  const [, amount, unit] = STRENGTH.exec(product.name) ?? [];

  return amount && unit ? `${amount} ${unit}` : undefined;
};

const amountOf = (strength: string) => Number(strength.replaceAll(/[^\d.]/gu, ""));

const ingredientOf = (product: StoreProductCard) =>
  product.line.toLowerCase().split(/\s+/u).slice(0, 2).join(" ");

const shortName = (product: StoreProductCard) =>
  product.nameMn.split(/,?\s\d[\d,.]*\s?(?:IU|мг|мкг|мл|г|ш|зөөлөн|капсул|шахмал)/u)[0] ??
  product.nameMn;

const toRow = (product: StoreProductCard) => {
  const { perDay } = supply(product);
  const stock = productStockState(product.stock);

  return {
    seed: toCartProductSeed(product),
    title: [shortName(product), strengthOf(product)?.replace(" ", "\u00A0")]
      .filter(Boolean)
      .join(" "),
    details: [
      product.brandName,
      countText(product),
      SWALLOWED.has(product.form) ? undefined : formText[product.form].toLowerCase(),
    ]
      .filter((detail) => detail !== undefined)
      .join(" · "),
    soldOut: stock === "out",
    note: stock === "in" ? perDay && `өдөрт ${money(perDay)}` : stockLabel(product.stock),
  };
};

const strengthsOf = (products: ReadonlyArray<StoreProductCard>) => {
  const [first] = products;
  const alike = first ? products.filter((p) => ingredientOf(p) === ingredientOf(first)) : [];

  const strengths = [...new Set(alike.flatMap((product) => strengthOf(product) ?? []))].toSorted(
    (a, b) => amountOf(a) - amountOf(b),
  );

  const units = new Set(strengths.map((strength) => strength.split(" ")[1]));

  return alike.length * 2 >= products.length && strengths.length > 1 && units.size === 1
    ? { alike, strengths }
    : { alike, strengths: [] };
};

const GOAL_LINKS = GOALS.map((goal) => ({ href: `/c/${goal.slug}`, label: goal.name }));

const shelvesOf = (query: string, products: ReadonlyArray<StoreProductCard>) => {
  const [first, ...others] = products;
  const top = products.slice(0, ROWS);

  const holdsTop = (link: { href: string }) =>
    link.href !== "/c/all" &&
    top.length > 1 &&
    top.every((product) => inCollection(product, link.href.slice(3)));

  const kinds = [
    ...GOAL_LINKS.filter((goal) => query.toLowerCase().startsWith(goal.label.toLowerCase())),
    ...SHOP_LINKS.filter(holdsTop),
    ...GOAL_LINKS.filter(holdsTop),
  ].slice(0, 1);

  const brands =
    first &&
    products.length >= FEWEST_FOR_A_BRAND &&
    others.every((product) => product.brandSlug === first.brandSlug)
      ? [{ href: `/b/${first.brandSlug}`, label: first.brandName }]
      : [];

  return [...kinds, ...brands].map(({ href, label }) => ({ href, label }));
};

type SearchRow = ReturnType<typeof toRow>;

const looksLike = (row: SearchRow) => (other: SearchRow) =>
  other.title === row.title && other.details === row.details;

const tellApart = (row: SearchRow, _index: number, rows: ReadonlyArray<SearchRow>) => {
  const ending = row.seed.nameMn.split(", ").at(-1) ?? "";

  return rows.filter(looksLike(row)).length > 1 && !/\d/u.test(ending)
    ? { ...row, details: `${row.details} · ${ending}` }
    : row;
};

const UNITS = new Map([
  ["iu", "IU"],
  ["mg", "mg"],
  ["мг", "mg"],
  ["mcg", "mcg"],
  ["мкг", "mcg"],
]);

const PACK = String.raw`(?!\s?(?:ш|зөөлөн|капс|таб|softgel|cap|tab|count|ct))`;

const SPLIT_THOUSANDS = new RegExp(
  String.raw`(?<=(?<![\p{L}\d])\d{1,3})[ ,](?=\d{3}(?!\d)${PACK})`,
  "giu",
);

const DOSE = new RegExp(
  String.raw`(?<![\p{L}\d])(\d{2,})(?:\s?(iu|mg|мг|mcg|мкг)(?![\p{L}\d])|(?![\p{L}\d])${PACK})`,
  "giu",
);

type Dose = { readonly amount: string; readonly unit: string | undefined };

const typedDoses = (query: string): ReadonlyArray<Dose> =>
  [
    ...query
      .replaceAll(/(?<!\p{L})(d3|д3|k2|к2|b12|б12|в12)(?=\d{3})/giu, "$1 ")
      .replaceAll(SPLIT_THOUSANDS, "")
      .matchAll(DOSE),
  ].map(([, amount = "", unit = ""]) => ({ amount, unit: UNITS.get(unit.toLowerCase()) }));

const isSold = (dose: Dose, names: ReadonlyArray<string>) =>
  names.some((name) =>
    dose.unit
      ? new RegExp(`(?<!\\d)${dose.amount} ?${dose.unit}\\b`, "u").test(name)
      : name.includes(dose.amount),
  );

export const missingStrength = (query: string, products: ReadonlyArray<StoreProductCard>) => {
  const { alike } = strengthsOf(products);
  const names = products.map((product) => product.name.replaceAll(",", ""));
  const units = new Set(alike.flatMap((product) => strengthOf(product)?.split(" ")[1] ?? []));
  const [unit] = units;

  const dose = typedDoses(query).find((typed) => typed.amount.length > 2 && !isSold(typed, names));

  return dose && units.size === 1 && alike.length * 2 >= products.length
    ? `${Number(dose.amount).toLocaleString("en-US")} ${dose.unit ?? unit}`
    : undefined;
};

export const toSearchResults = (
  query: string,
  picked: string | null,
  products: ReadonlyArray<StoreProductCard>,
) => {
  const { alike, strengths } = strengthsOf(products);

  const isTyped = (entry: string) =>
    typedDoses(query).some(
      (dose) =>
        dose.amount === String(amountOf(entry)) && entry.endsWith(` ${dose.unit ?? ""}`.trimEnd()),
    );

  const strength =
    strengths.find((entry) => (picked === null ? isTyped(entry) : entry === picked)) ?? "";

  const shown = strength ? alike.filter((product) => strengthOf(product) === strength) : products;

  return {
    total: products.length,
    missing: missingStrength(query, products),
    rows: shown.slice(0, ROWS).map(toRow).map(tellApart),
    shelves: shelvesOf(query, products),
    strengths,
    strength,
  };
};

export type SearchResults = ReturnType<typeof toSearchResults>;
