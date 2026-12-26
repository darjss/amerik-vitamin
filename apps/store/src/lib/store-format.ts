import type {
  ProductForm,
  ResolvedPaymentLink,
  StoreConfigView,
  StoreProductCard,
} from "@amerik/contracts";
import { digits } from "@amerik/sdk/format";

const PHONE_PATTERN = /^[6-9]\d{7}$/u;

export const isValidPhone = (digitsValue: string) => PHONE_PATTERN.test(digitsValue);

const COUNTRY_CODE = "976";

export const localPhone = (text: string) => {
  const typed = text.replaceAll(/[^\d+]/gu, "");
  const bare = digits(typed.replace(/^(?:\+|00)976/u, ""));
  const local = /^976\d{8}/u.test(bare) ? bare.slice(COUNTRY_CODE.length) : bare;

  return /^\+(?:97?)?$/u.test(typed)
    ? typed
    : local.slice(0, local.startsWith(COUNTRY_CODE) ? COUNTRY_CODE.length + 8 : 8);
};

export const formText: Record<ProductForm, string> = {
  softgel: "Зөөлөн капсул",
  capsule: "Капсул",
  tablet: "Шахмал",
  chewable: "Зажилдаг шахмал",
  gummy: "Гамми",
  lozenge: "Хөхдөг шахмал",
  powder: "Нунтаг",
  liquid: "Шингэн",
  drops: "Дусал",
  other: "Бусад",
};

type SupplyInput = {
  readonly form: ProductForm;
  readonly count: number;
  readonly price: number;
  readonly servingSize: number | null;
  readonly servings: number | null;
  readonly dailyUnits: number | null;
};

const BULK_UNITS = new Map<ProductForm, string>([
  ["powder", "г"],
  ["liquid", "мл"],
  ["drops", "дусал"],
]);

export const countText = (product: Pick<SupplyInput, "form" | "count">) =>
  `${product.count} ${BULK_UNITS.get(product.form) ?? "ш"}`;

export const strengthText = (potency: string) =>
  potency.replaceAll("mcg", "мкг").replaceAll("mg", "мг");

export const nameParts = (product: Pick<StoreProductCard, "nameMn" | "form" | "count">) => {
  const parts = product.nameMn.split(", ");
  const at = parts.findIndex((part) => part.startsWith(`${product.count} `));

  return at > 0
    ? {
        name: parts.slice(0, at).join(", "),
        count: parts[at] ?? countText(product),
        variant: parts.slice(at + 1).join(", "),
      }
    : { name: product.nameMn, count: countText(product), variant: "" };
};

const amountsAgree = (product: SupplyInput) =>
  product.servingSize === null ||
  ((product.dailyUnits === null || product.dailyUnits % product.servingSize === 0) &&
    (product.servings === null ||
      Math.floor(product.count / product.servingSize) === product.servings));

export const supply = (product: SupplyInput) => {
  const days = BULK_UNITS.has(product.form)
    ? product.servings
    : product.dailyUnits !== null && product.dailyUnits > 0 && amountsAgree(product)
      ? Math.floor(product.count / product.dailyUnits)
      : null;

  return days !== null && days > 0
    ? { days, perDay: Math.round(product.price / days) }
    : { days: undefined, perDay: undefined };
};

const UNWRITTEN = /^(?:null|undefined|unknown|n\/a|[-–])?$/iu;

export const isWritten = (text: string) => !UNWRITTEN.test(text.trim());

export const writtenAmount = (text: string | null) => (text && /\d/u.test(text) ? text : undefined);

const bundleDiscountPct = (quantity: number, config: StoreConfigView) =>
  quantity >= 3 ? config.bundle3DiscountPct : quantity === 2 ? config.bundle2DiscountPct : 0;

export const bundleLineUnitPrice = (
  unitPrice: number,
  quantity: number,
  config: StoreConfigView,
) => {
  const discountPct = bundleDiscountPct(quantity, config);

  return discountPct > 0 ? Math.round((unitPrice * (100 - discountPct)) / 100) : unitPrice;
};

export const bundleQuote = (unitPrice: number, quantity: number, config: StoreConfigView) => {
  const full = unitPrice * quantity;
  const discountPct = bundleDiscountPct(quantity, config);
  const total = bundleLineUnitPrice(unitPrice, quantity, config) * quantity;

  return { full, total, saved: full - total, discountPct };
};

export type CutoffConfig = {
  readonly cutoffHourUb: number;
  readonly cutoffMinuteUb: number;
};

export const formatCutoffTime = (config: CutoffConfig) => {
  const hh = String(config.cutoffHourUb).padStart(2, "0");
  const mm = String(config.cutoffMinuteUb).padStart(2, "0");

  return `${hh}:${mm}`;
};

export const leavesToday = (config: CutoffConfig, now: string) => now < formatCutoffTime(config);

export type StockState = "out" | "low" | "in";

export const productStockState = (stock: number | null): StockState =>
  stock !== null && stock <= 0 ? "out" : stock !== null && stock <= 3 ? "low" : "in";

export const stockLabel = (stock: number | null) => {
  const state = productStockState(stock);

  return state === "out"
    ? "Дууссан"
    : state === "low"
      ? `Сүүлийн ${stock ?? 0} ш`
      : stock === null
        ? "Бэлэн"
        : `Бэлэн · ${stock} ш`;
};

export const isOrderPaid = (order: ResolvedPaymentLink["order"]) =>
  order.status !== "cancelled" && (order.status !== "new" || order.balance <= 0);
