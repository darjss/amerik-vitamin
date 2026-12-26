import type { ProductId, StoreConfigView } from "@amerik/contracts";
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
import type { JsonValue } from "./device-store";
import {
  hasUnpaidOrders,
  readDevice,
  readFiniteNumber,
  readList,
  readString,
  toEntryMap,
  writeDevice,
} from "./device-store";
import { bundleQuote } from "./store-format";
import type { OrderedLine } from "./unpaid-orders";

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

export const toCartProductSeed = (
  product: Omit<CartProductSeed, "image"> & { readonly images: ReadonlyArray<string> },
): CartProductSeed => ({
  id: product.id,
  slug: product.slug,
  nameMn: product.nameMn,
  brandName: product.brandName,
  price: product.price,
  stock: product.stock,
  image: product.images[0] ?? null,
});

export type CartItem = {
  product: CartProductSeed;
  quantity: number;
};

export type CartNotice = {
  readonly id: ProductId;
  readonly name: string;
  readonly href: string | undefined;
  readonly text: string;
};

type CartState = {
  items: Array<CartItem>;
  notices: Array<CartNotice>;
  open: boolean;
};

const readNullable = <A,>(
  map: Map<string, JsonValue>,
  key: string,
  read: (map: Map<string, JsonValue>, key: string) => A,
) => (map.get(key) === null ? null : read(map, key));

const decodeCartProductSeed = (value: JsonValue | undefined): CartProductSeed | undefined => {
  const map = toEntryMap(value);

  return map
    ? (() => {
        const id = readString(map, "id");
        const slug = readString(map, "slug");
        const nameMn = readString(map, "nameMn");
        const brandName = readString(map, "brandName");
        const price = readFiniteNumber(map, "price");
        const stock = readNullable(map, "stock", readFiniteNumber);
        const image = readNullable(map, "image", readString);

        return id &&
          slug !== undefined &&
          nameMn !== undefined &&
          brandName !== undefined &&
          price !== undefined &&
          stock !== undefined &&
          image !== undefined
          ? { id: id as ProductId, slug, nameMn, brandName, price, stock, image }
          : undefined;
      })()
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

const readStoredCart = () => {
  const stored = readDevice(CART_STORAGE_KEY);

  return Array.isArray(stored) ? readList(stored, decodeCartItem) : undefined;
};

const withoutOrdered = (items: ReadonlyArray<CartItem>, ordered: ReadonlyArray<OrderedLine>) =>
  items.flatMap((item) => {
    const bought = ordered.find((line) => line.productId === item.product.id)?.quantity ?? 0;
    const quantity = item.quantity - bought;

    return quantity > 0 ? [{ product: item.product, quantity }] : [];
  });

export const maxQuantity = (product: CartProductSeed) =>
  product.stock === null ? 99 : Math.max(0, product.stock);

const withStored = (added: ReadonlyArray<CartItem>, stored: ReadonlyArray<CartItem>) => [
  ...stored.map((item) => {
    const extra = added.find((entry) => entry.product.id === item.product.id);

    return extra
      ? {
          product: extra.product,
          quantity: Math.min(maxQuantity(extra.product), item.quantity + extra.quantity),
        }
      : item;
  }),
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
  const [helpOpen, setHelpOpen] = createSignal(false);

  const [state, setState] = createStore<CartState>({
    items: [],
    notices: [],
    open: false,
  });

  const count = () => state.items.reduce((sum, item) => sum + item.quantity, 0);

  const removeOrdered = (ordered: ReadonlyArray<OrderedLine>) => {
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

  const dropPaidOrders = async () => {
    const _dropped = hasUnpaidOrders()
      ? await import("./unpaid-orders").then(({ settleUnpaidOrders }) =>
          settleUnpaidOrders(removeOrdered),
        )
      : undefined;
  };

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
    const _restoring = hasUnpaidOrders()
      ? void Promise.race([
          dropPaidOrders(),
          new Promise((resolve) => setTimeout(resolve, PAID_CHECK_LIMIT_MS)),
        ]).then(restoreCart, restoreCart)
      : restoreCart();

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
    const nextQty = Math.min(maxQuantity(product), current + quantity);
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
      const allowed = item ? Math.min(maxQuantity(item.product), quantity) : 0;

      const _updated = item
        ? allowed <= 0
          ? draft.items.splice(index, 1)
          : (item.quantity = allowed)
        : undefined;
    });
  };

  const updatePrices = (prices: ReadonlyArray<Pick<CartProductSeed, "id" | "price">>) =>
    setState((draft) => {
      for (const item of draft.items) {
        const price = prices.find(({ id }) => id === item.product.id)?.price;
        item.product = { ...item.product, price: price ?? item.product.price };
      }
    });

  const applyChecked = (items: ReadonlyArray<CartItem>, notices: ReadonlyArray<CartNotice>) =>
    setState((draft) => {
      draft.items = [...items];
      draft.notices = [
        ...draft.notices.filter(({ id }) => notices.every((notice) => notice.id !== id)),
        ...notices,
      ];
    });

  const clearNotices = () =>
    setState((draft) => {
      draft.notices = [];
    });

  const setOpen = (open: boolean) =>
    setState((draft) => {
      draft.open = open;
      draft.notices = open ? [] : draft.notices;
    });

  const fullPrice = () =>
    state.items.reduce((sum, item) => sum + item.product.price * item.quantity, 0);

  const totals = (config: StoreConfigView) => {
    const totalBottles = count();
    const subtotal = fullPrice();

    const discountedSubtotal = state.items.reduce(
      (sum, item) => sum + bundleQuote(item.product.price, item.quantity, config).total,
      0,
    );

    const deliveryFee = totalBottles > 0 ? config.deliveryFee : 0;

    return {
      totalBottles,
      subtotal,
      discountAmount: subtotal - discountedSubtotal,
      discountedSubtotal,
      deliveryFee,
      grandTotal: discountedSubtotal + deliveryFee,
    };
  };

  const trackCheckout = (config: StoreConfigView | undefined) =>
    trackInitiateCheckout({
      items: state.items.map((item) => ({ id: item.product.id, quantity: item.quantity })),
      value: config ? totals(config).discountedSubtotal : fullPrice(),
    });

  return {
    state,
    ready: hydrated,
    expectedFilled,
    helpOpen,
    setHelpOpen,
    count,
    addItem,
    setQuantity,
    updatePrices,
    applyChecked,
    clearNotices,
    removeOrdered,
    dropPaidOrders,
    trackCheckout,
    openCart: () => setOpen(true),
    closeCart: () => setOpen(false),
    totals,
  };
};

export type CartApi = ReturnType<typeof createCartState>;

export const CartContext = createContext<CartApi>();

export const useCart = () => useContext(CartContext);
