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

export const toSearchResults = (query: string, products: ReadonlyArray<StoreProductCard>) => ({
  total: products.length,
  rows: products.slice(0, ROWS).map(toRow).map(tellApart),
  shelves: shelvesOf(query, products),
});

export type SearchResults = ReturnType<typeof toSearchResults>;
