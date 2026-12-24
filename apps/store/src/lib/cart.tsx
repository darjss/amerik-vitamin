import type { Fulfillment, ProductId, StoreConfigView } from "@amerik/contracts";
import { getRequestEvent, isServer } from "@solidjs/web";
import {
  createContext,
  createEffect,
  createSignal,
  createStore,
  onSettled,
  useContext,
} from "solid-js";

import { trackAddToCart, trackInitiateCheckout } from "../components/Analytics";
import { resolvePaymentLinkAction } from "../frames/store-actions";
import type { JsonValue } from "./device-store";
import { readDevice, readFiniteNumber, readString, toEntryMap, writeDevice } from "./device-store";
import { bundleDiscountPct, bundleLineUnitPrice } from "./store-format";
import type { OrderedLine } from "./unpaid-orders";
import {
  forgetUnpaidOrder,
  isOrderPaid,
  readUnpaidOrders,
  takeOrderedLines,
} from "./unpaid-orders";

const CART_STORAGE_KEY = "amerik.store.cart.v1";

const PAID_CHECK_LIMIT_MS = 2500;

const FILLED_CART_COOKIE = "amerik_cart=filled";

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

const readNullableString = (map: Map<string, JsonValue>, key: string) => {
  const value = map.get(key);

  return value === null
    ? null
    : value !== undefined && value.constructor === String
      ? (value as string)
      : undefined;
};

const readNullableFiniteNumber = (map: Map<string, JsonValue>, key: string) => {
  const value = map.get(key);

  return value === null ? null : Number.isFinite(value) ? Number(value) : undefined;
};

const decodeCartProductSeed = (value: JsonValue | undefined): CartProductSeed | undefined => {
  const map = toEntryMap(value);
  const id = map ? readString(map, "id") : undefined;
  const slug = map ? readString(map, "slug") : undefined;
  const nameMn = map ? readString(map, "nameMn") : undefined;
  const brandName = map ? readString(map, "brandName") : undefined;
  const price = map ? readFiniteNumber(map, "price") : undefined;
  const stock = map ? readNullableFiniteNumber(map, "stock") : undefined;
  const image = map ? readNullableString(map, "image") : undefined;

  return id !== undefined &&
    id.length > 0 &&
    slug !== undefined &&
    nameMn !== undefined &&
    brandName !== undefined &&
    price !== undefined &&
    stock !== undefined &&
    image !== undefined
    ? {
        id: id as ProductId,
        slug,
        nameMn,
        brandName,
        price,
        stock,
        image,
      }
    : undefined;
};

export const parseCartProductSeedJson = (raw: string): CartProductSeed | undefined => {
  try {
    const parsed: JsonValue = JSON.parse(raw);

    return decodeCartProductSeed(parsed);
  } catch {
    return undefined;
  }
};

const decodeCartItem = (value: JsonValue | undefined): CartItem | undefined => {
  const map = toEntryMap(value);
  const product = map ? decodeCartProductSeed(map.get("product")) : undefined;
  const quantity = map ? readFiniteNumber(map, "quantity") : undefined;

  return product !== undefined &&
    quantity !== undefined &&
    Number.isInteger(quantity) &&
    quantity > 0
    ? { product, quantity }
    : undefined;
};

const readStoredCart = (): Array<CartItem> | undefined => {
  const stored = readDevice(CART_STORAGE_KEY);

  return Array.isArray(stored)
    ? stored.flatMap((entry) => {
        const item = decodeCartItem(entry);

        return item ? [item] : [];
      })
    : undefined;
};

const withoutOrdered = (items: ReadonlyArray<CartItem>, ordered: ReadonlyArray<OrderedLine>) =>
  items.flatMap((item) => {
    const bought = ordered.find((line) => line.productId === item.product.id)?.quantity ?? 0;
    const quantity = item.quantity - bought;

    return quantity > 0 ? [{ product: item.product, quantity }] : [];
  });

const withStored = (added: ReadonlyArray<CartItem>, stored: ReadonlyArray<CartItem>) => [
  ...stored.map((item) => ({
    product: item.product,
    quantity:
      item.quantity + (added.find((entry) => entry.product.id === item.product.id)?.quantity ?? 0),
  })),
  ...added.filter((item) => stored.every((entry) => entry.product.id !== item.product.id)),
];

const cookieHeader = () =>
  isServer ? (getRequestEvent()?.request.headers.get("cookie") ?? "") : document.cookie;

const expectsFilledCart = () => cookieHeader().split("; ").includes(FILLED_CART_COOKIE);

const rememberFilledCart = (filled: boolean) => {
  document.cookie = `${FILLED_CART_COOKIE}; path=/; samesite=lax; max-age=${filled ? 31_536_000 : 0}`;
};

export const createCartState = () => {
  const expectedFilled = expectsFilledCart();
  const [hydrated, setHydrated] = createSignal(false);
  const [listOpen, setListOpen] = createSignal(false);
  const [helpOpen, setHelpOpen] = createSignal(false);
  const [saved, setSaved] = createSignal<string[]>([]);

  const [state, setState] = createStore<CartState>({
    items: [],
    open: false,
  });

  const count = () => state.items.reduce((sum, item) => sum + item.quantity, 0);

  const toggleSaved = (slug: string) =>
    setSaved((items) =>
      items.includes(slug) ? items.filter((item) => item !== slug) : [...items, slug],
    );

  const savedKey = "amerik.saved.v1";
  onSettled(() => {
    try {
      setSaved((localStorage.getItem(savedKey) ?? "").split(",").filter(Boolean));
    } catch {
      return;
    }
  });
  createEffect(
    () => (hydrated() ? saved().join(",") : undefined),
    (items) => {
      try {
        const _saved = items === undefined ? undefined : localStorage.setItem(savedKey, items);
      } catch {
        return;
      }
    },
  );

  const removeOrdered = (code: string) => {
    const ordered = takeOrderedLines(code);

    const _removed =
      ordered.length === 0
        ? undefined
        : hydrated()
          ? setState((draft) => {
              draft.items = withoutOrdered(draft.items, ordered);
            })
          : writeDevice(
              CART_STORAGE_KEY,
              JSON.stringify(withoutOrdered(readStoredCart() ?? [], ordered)),
            );
  };

  const checkUnpaidOrder = async (code: string) => {
    const link = await resolvePaymentLinkAction(code);
    const paid = link.ok && isOrderPaid(link.data.order);

    const dead = link.ok ? link.expired || link.data.order.status === "cancelled" : link.notFound;

    const _settled = paid ? removeOrdered(code) : dead ? forgetUnpaidOrder(code) : undefined;
  };

  const dropPaidOrders = () =>
    Promise.allSettled(
      readUnpaidOrders()
        .filter(({ code }) => window.location.pathname !== `/pay/${code}`)
        .map(({ code }) => checkUnpaidOrder(code)),
    );

  const restoreCart = () => {
    const stored = readStoredCart() ?? [];

    const _restored =
      stored.length > 0
        ? setState((draft) => {
            draft.items = withStored(draft.items, stored);
          })
        : undefined;

    setHydrated(true);
  };

  const followStoredCart = () => {
    const stored = hydrated() ? readStoredCart() : undefined;

    const _followed =
      stored !== undefined && JSON.stringify(stored) !== JSON.stringify(state.items)
        ? setState((draft) => {
            draft.items = stored;
          })
        : undefined;
  };

  onSettled(() => {
    const _restoring =
      readUnpaidOrders().length === 0
        ? restoreCart()
        : void Promise.race([
            dropPaidOrders(),
            new Promise((resolve) => setTimeout(resolve, PAID_CHECK_LIMIT_MS)),
          ]).then(restoreCart);

    const onStorage = (event: StorageEvent) =>
      event.key === CART_STORAGE_KEY ? followStoredCart() : undefined;

    const onVisible = () =>
      document.hidden ? undefined : (followStoredCart(), void dropPaidOrders());

    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisible);
    };
  });

  createEffect(
    () => ({
      ready: hydrated(),
      filled: state.items.length > 0,
      serialized: JSON.stringify(state.items),
    }),
    (next) => {
      const _saved = next.ready
        ? (writeDevice(CART_STORAGE_KEY, next.serialized), rememberFilledCart(next.filled))
        : undefined;
    },
  );

  const addItem = (product: CartProductSeed, quantity = 1) => {
    const current = state.items.find((item) => item.product.id === product.id)?.quantity ?? 0;
    const maxStock = product.stock === null ? 99 : Math.max(0, product.stock);
    const nextQty = Math.min(maxStock, current + quantity);
    const added = nextQty - current;

    setState((draft) => {
      const existing = draft.items.find((item) => item.product.id === product.id);

      const _updated =
        nextQty <= 0
          ? undefined
          : existing
            ? (existing.quantity = nextQty)
            : draft.items.push({ product, quantity: nextQty });
    });

    const _tracked =
      added > 0
        ? trackAddToCart({
            id: product.id,
            name: product.nameMn,
            price: product.price,
            quantity: added,
          })
        : undefined;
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

  const totals = (config: StoreConfigView, fulfillment: Fulfillment = "courier") => {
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
    const deliveryFee = totalBottles > 0 && fulfillment !== "pickup" ? config.deliveryFee : 0;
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

  const trackCheckout = (config: StoreConfigView | undefined) =>
    trackInitiateCheckout({
      items: state.items.map((item) => ({ id: item.product.id, quantity: item.quantity })),
      value: config
        ? totals(config).discountedSubtotal
        : state.items.reduce((sum, item) => sum + item.product.price * item.quantity, 0),
    });

  return {
    state,
    ready: hydrated,
    expectedFilled,
    saved,
    toggleSaved,
    listOpen,
    setListOpen,
    helpOpen,
    setHelpOpen,
    count,
    addItem,
    setQuantity,
    removeItem,
    removeOrdered,
    dropPaidOrders,
    trackCheckout,
    openCart,
    closeCart,
    totals,
  };
};

export type CartApi = ReturnType<typeof createCartState>;

export const CartContext = createContext<CartApi>();

export const useCart = () => useContext(CartContext);
