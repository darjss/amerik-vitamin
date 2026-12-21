import type { ProductId, StoreConfigView } from "@amerik/contracts";
import { createContext, createStore, useContext } from "solid-js";

import { bundleDiscountPct, bundleLineUnitPrice } from "./store-format";

export type CartProductSeed = {
  readonly id: ProductId;
  readonly slug: string;
  readonly nameMn: string;
  readonly brandName: string;
  readonly price: number;
  readonly stock: number | null;
  readonly image: string | null;
};

export const toCartProductSeed = (product: {
  readonly id: ProductId;
  readonly slug: string;
  readonly nameMn: string;
  readonly brandName: string;
  readonly price: number;
  readonly stock: number | null;
  readonly images: ReadonlyArray<string>;
}): CartProductSeed => ({
  id: product.id,
  slug: product.slug,
  nameMn: product.nameMn,
  brandName: product.brandName,
  price: product.price,
  stock: product.stock,
  image: product.images[0] ?? null,
});

type CartItem = {
  product: CartProductSeed;
  quantity: number;
};

type CartState = {
  items: Array<CartItem>;
  open: boolean;
};

export const createCartState = () => {
  const [state, setState] = createStore<CartState>({
    items: [],
    open: false,
  });

  const addItem = (product: CartProductSeed, quantity = 1) => {
    setState((draft) => {
      const existing = draft.items.find((item) => item.product.id === product.id);
      const maxStock = product.stock === null ? 99 : Math.max(0, product.stock);
      const nextQty = Math.min(maxStock, (existing?.quantity ?? 0) + quantity);

      const _updated =
        nextQty <= 0
          ? undefined
          : existing
            ? (existing.quantity = nextQty)
            : draft.items.push({ product, quantity: nextQty });
    });
  };

  const setQuantity = (productId: ProductId, quantity: number) => {
    setState((draft) => {
      const index = draft.items.findIndex((item) => item.product.id === productId);
      const item = draft.items[index];
      const maxStock = item?.product.stock === null ? 99 : (item?.product.stock ?? 0);
      const clamped = Math.min(maxStock, Math.max(0, quantity));

      const _updated =
        index < 0
          ? undefined
          : clamped <= 0
            ? draft.items.splice(index, 1)
            : item
              ? (item.quantity = clamped)
              : undefined;
    });
  };

  const removeItem = (productId: ProductId) => {
    setQuantity(productId, 0);
  };

  const clearCart = () => {
    setState((draft) => {
      draft.items = [];
    });
  };

  const openCart = () => {
    setState((draft) => {
      draft.open = true;
    });
  };

  const closeCart = () => {
    setState((draft) => {
      draft.open = false;
    });
  };

  const totals = (config: StoreConfigView) => {
    const totalBottles = state.items.reduce((sum, item) => sum + item.quantity, 0);
    const subtotal = state.items.reduce((sum, item) => sum + item.product.price * item.quantity, 0);

    const discountedSubtotal = state.items.reduce(
      (sum, item) =>
        sum + bundleLineUnitPrice(item.product.price, item.quantity, config) * item.quantity,
      0,
    );

    const discountAmount = subtotal - discountedSubtotal;

    const maxLineQty = state.items.reduce((max, item) => Math.max(max, item.quantity), 0);
    const discountPct = bundleDiscountPct(maxLineQty, config);
    const deliveryFee = totalBottles > 0 ? config.deliveryFee : 0;
    const grandTotal = discountedSubtotal + deliveryFee;

    return {
      totalBottles,
      subtotal,
      discountPct,
      discountAmount,
      discountedSubtotal,
      deliveryFee,
      grandTotal,
    };
  };

  return {
    state,
    addItem,
    setQuantity,
    removeItem,
    clearCart,
    openCart,
    closeCart,
    totals,
  };
};

export type CartApi = ReturnType<typeof createCartState>;

export const CartContext = createContext<CartApi>();

export const useCart = () => useContext(CartContext);
