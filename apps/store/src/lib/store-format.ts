import type { ProductForm, ResolvedPaymentLink, StoreConfigView } from "@amerik/contracts";

const PHONE_PATTERN = /^[6-9]\d{7}$/u;

export const isValidPhone = (digitsValue: string) => PHONE_PATTERN.test(digitsValue);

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
  ["drops", "мл"],
]);

export const countText = (product: Pick<SupplyInput, "form" | "count">) =>
  `${product.count} ${BULK_UNITS.get(product.form) ?? "ш"}`;

export const supply = (product: SupplyInput) => {
  const byServing =
    product.servings !== null &&
    (BULK_UNITS.has(product.form) || product.dailyUnits === product.servingSize);

  const days = byServing
    ? product.servings
    : product.dailyUnits !== null && product.dailyUnits > 0
      ? Math.floor(product.count / product.dailyUnits)
      : null;

  return days !== null && days > 0
    ? { days, perDay: Math.round(product.price / days) }
    : { days: undefined, perDay: undefined };
};

export const bundleDiscountPct = (quantity: number, config: StoreConfigView) =>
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
  const discountedUnit = bundleLineUnitPrice(unitPrice, quantity, config);
  const total = discountedUnit * quantity;
  const saved = full - total;

  return { full, total, saved, discountPct, unitPrice: discountedUnit };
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
