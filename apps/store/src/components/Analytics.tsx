import type { OrderId, ProductId } from "@amerik/contracts";
import { useLocation } from "@solidjs/router";
import { isServer } from "@solidjs/web";
import { createEffect, onSettled } from "solid-js";

type FbqFn = ((...args: ReadonlyArray<unknown>) => void) & {
  callMethod?: (...args: ReadonlyArray<unknown>) => void;
  push?: FbqFn;
  loaded?: boolean;
  version?: string;
  queue?: Array<ReadonlyArray<unknown>>;
  disablePushState?: boolean;
};

type PosthogInitConfig = {
  readonly api_host: string;
  readonly capture_exceptions: {
    readonly capture_unhandled_errors: boolean;
    readonly capture_unhandled_rejections: boolean;
  };
};

type PosthogEventProperties = {
  readonly product_id?: ProductId;
  readonly product_name?: string;
  readonly product_price?: number;
  readonly product_slug?: string;
  readonly quantity?: number;
  readonly value?: number;
  readonly num_items?: number;
  readonly order_id?: OrderId;
  readonly event_key?: string;
};

type PosthogClient = {
  init: (key: string, config: PosthogInitConfig) => void;
  capture: (event: string, properties?: PosthogEventProperties) => void;
};

declare global {
  interface Window {
    fbq?: FbqFn;
    _fbq?: FbqFn;
    posthog?: PosthogClient;
  }
}

type PixelContent = {
  readonly id: ProductId;
  readonly quantity: number;
};

type PixelParams = {
  readonly content_ids?: ReadonlyArray<ProductId>;
  readonly content_type?: "product";
  readonly contents?: ReadonlyArray<PixelContent>;
  readonly currency: "MNT";
  readonly num_items?: number;
  readonly value: number;
};

type PixelOptions = {
  readonly eventID: string;
};

type MetaPixelEvent = "AddToCart" | "InitiateCheckout" | "Purchase" | "ViewContent";

const readEnvString = (value: string | undefined): string | undefined =>
  value !== undefined && value.trim().length > 0 ? value.trim() : undefined;

const metaPixelCode = () => readEnvString(import.meta.env.VITE_META_PIXEL_ID);

const posthogKey = () => readEnvString(import.meta.env.VITE_POSTHOG_KEY);

const posthogHost = () =>
  readEnvString(import.meta.env.VITE_POSTHOG_HOST) ?? "https://us.i.posthog.com";

const posthogAssetUrl = (host: string) =>
  host.includes("eu.i.posthog.com")
    ? "https://eu-assets.i.posthog.com/static/array.js"
    : "https://us-assets.i.posthog.com/static/array.js";

const trackPixel = (event: MetaPixelEvent, params: PixelParams, options?: PixelOptions) => {
  const _tracked = isServer ? undefined : window.fbq?.("track", event, params, options);
};

const capturePosthog = (event: string, properties: PosthogEventProperties) => {
  const _captured = isServer ? undefined : window.posthog?.capture(event, properties);
};

export const trackViewContent = (product: {
  readonly id: ProductId;
  readonly name: string;
  readonly price: number;
  readonly slug: string;
}) => {
  trackPixel("ViewContent", {
    content_ids: [product.id],
    content_type: "product",
    currency: "MNT",
    value: product.price,
  });

  capturePosthog("product_viewed", {
    product_id: product.id,
    product_name: product.name,
    product_price: product.price,
    product_slug: product.slug,
  });
};

export const trackAddToCart = (item: {
  readonly id: ProductId;
  readonly name: string;
  readonly price: number;
  readonly quantity: number;
}) => {
  trackPixel("AddToCart", {
    content_ids: [item.id],
    content_type: "product",
    contents: [{ id: item.id, quantity: item.quantity }],
    currency: "MNT",
    num_items: item.quantity,
    value: item.price * item.quantity,
  });

  capturePosthog("add_to_cart", {
    product_id: item.id,
    product_name: item.name,
    product_price: item.price,
    quantity: item.quantity,
    value: item.price * item.quantity,
  });
};

export const trackInitiateCheckout = (payload: {
  readonly items: ReadonlyArray<PixelContent>;
  readonly value: number;
}) => {
  const numItems = payload.items.reduce((sum, item) => sum + item.quantity, 0);

  trackPixel("InitiateCheckout", {
    content_ids: payload.items.map((item) => item.id),
    content_type: "product",
    contents: payload.items,
    currency: "MNT",
    num_items: numItems,
    value: payload.value,
  });

  capturePosthog("initiate_checkout", {
    num_items: numItems,
    value: payload.value,
  });
};

export const trackPurchase = (payload: {
  readonly orderId: OrderId;
  readonly items: ReadonlyArray<PixelContent>;
  readonly value: number;
  readonly dedupeKey?: string;
}) => {
  const numItems = payload.items.reduce((sum, item) => sum + item.quantity, 0);
  const eventID = payload.dedupeKey ?? payload.orderId;

  trackPixel(
    "Purchase",
    {
      content_ids: payload.items.map((item) => item.id),
      content_type: "product",
      contents: payload.items,
      currency: "MNT",
      num_items: numItems,
      value: payload.value,
    },
    { eventID },
  );

  capturePosthog("purchase", {
    order_id: payload.orderId,
    event_key: eventID,
    num_items: numItems,
    value: payload.value,
  });
};

const installMetaPixel = (code: string) => {
  const existing = window.fbq;

  const ensureFbq = () => {
    const queue: Array<ReadonlyArray<unknown>> = [];

    const fbq: FbqFn = (...args) => {
      const _sent = fbq.callMethod ? fbq.callMethod(...args) : queue.push(args);
    };

    window._fbq = fbq;
    window.fbq = fbq;
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = "2.0";
    fbq.queue = queue;
    fbq.disablePushState = true;

    const script = document.createElement("script");
    script.async = true;
    script.src = "https://connect.facebook.net/en_US/fbevents.js";
    document.head.appendChild(script);

    fbq("init", code);

    return fbq;
  };

  return existing ?? ensureFbq();
};

const installPosthog = (key: string, host: string) => {
  const existingScript = document.querySelector<HTMLScriptElement>("script[data-amerik-posthog]");

  const init = () => {
    window.posthog?.init(key, {
      api_host: host,
      capture_exceptions: {
        capture_unhandled_errors: true,
        capture_unhandled_rejections: true,
      },
    });
  };

  const _installed = existingScript
    ? undefined
    : (() => {
        const script = document.createElement("script");
        script.async = true;
        script.src = posthogAssetUrl(host);
        script.dataset.amerikPosthog = "true";
        script.addEventListener("load", init, { once: true });
        document.head.appendChild(script);
      })();
};

export function Analytics() {
  const location = useLocation();
  let lastTrackedPath = "";

  onSettled(() => {
    const phKey = posthogKey();

    const _ph = !isServer && phKey ? installPosthog(phKey, posthogHost()) : undefined;
  });

  createEffect(
    () => location.pathname,
    (pathname) => {
      const code = metaPixelCode();

      const _tracked =
        !isServer && code && pathname !== lastTrackedPath
          ? ((lastTrackedPath = pathname), installMetaPixel(code)("track", "PageView"))
          : undefined;
    },
  );

  return null;
}
