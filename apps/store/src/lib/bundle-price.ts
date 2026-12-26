import type { StoreConfigView } from "@amerik/contracts";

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
