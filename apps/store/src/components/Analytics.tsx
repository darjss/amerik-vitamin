import type { OrderId, ProductId } from "@amerik/contracts";
import { useLocation } from "@solidjs/router";
import { isServer } from "@solidjs/web";
import { createEffect } from "solid-js";

type FbqFn = ((...args: ReadonlyArray<unknown>) => void) & {
  callMethod?: (...args: ReadonlyArray<unknown>) => void;
  push?: FbqFn;
  loaded?: boolean;
  version?: string;
  queue?: Array<ReadonlyArray<unknown>>;
  disablePushState?: boolean;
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
  readonly $current_url?: string;
  readonly $pathname?: string;
  readonly $referrer?: string;
  readonly $referring_domain?: string;
};

type PosthogCaptureEvent = {
  readonly event: string;
  readonly properties?: PosthogEventProperties;
};

type PosthogInitConfig = {
  readonly api_host: string;
  readonly autocapture: boolean;
  readonly capture_pageview: boolean;
  readonly capture_pageleave: boolean;
  readonly capture_dead_clicks: boolean;
  readonly disable_surveys: boolean;
  readonly session_recording: {
    readonly maskAllInputs: boolean;
  };
  readonly capture_exceptions: {
    readonly capture_unhandled_errors: boolean;
    readonly capture_unhandled_rejections: boolean;
  };
  readonly before_send?: (event: PosthogCaptureEvent | null) => PosthogCaptureEvent | null;
  readonly loaded?: (posthog: PosthogClient) => void;
};

type PosthogClient = {
  init: (key: string, config: PosthogInitConfig) => void;
  capture: (event: string, properties?: PosthogEventProperties) => void;
  startSessionRecording: () => void;
  stopSessionRecording: () => void;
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

type QueuedPosthogEvent = {
  readonly event: string;
  readonly properties: PosthogEventProperties;
};

type QueuedPixelEvent = {
  readonly event: MetaPixelEvent;
  readonly params: PixelParams;
  readonly options?: PixelOptions;
};

const PRIVATE_PATH_PREFIXES = [
  "/_internal/",
  "/checkout",
  "/pay/",
  "/order/",
  "/_server",
  "/rpc",
] as const;

const MAX_POSTHOG_QUEUE = 50;

const posthogQueue: Array<QueuedPosthogEvent> = [];

const metaPixelQueue: Array<QueuedPixelEvent> = [];

let posthogReady = false;

const isPrivateAnalyticsPath = (pathname: string) =>
  pathname === "/pay" ||
  pathname === "/order" ||
  pathname === "/checkout" ||
  pathname === "/rpc" ||
  PRIVATE_PATH_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(prefix));

const isCurrentRoutePrivate = () => isServer || isPrivateAnalyticsPath(window.location.pathname);

const parsePathname = (rawUrl: string | undefined): string | undefined => {
  try {
    return rawUrl ? new URL(rawUrl, window.location.origin).pathname : undefined;
  } catch {
    return undefined;
  }
};

const sanitizeUrlValue = (rawUrl: string | undefined): string | undefined => {
  const pathname = parsePathname(rawUrl);

  return pathname === undefined
    ? undefined
    : isPrivateAnalyticsPath(pathname)
      ? window.location.origin
      : rawUrl;
};

const sanitizedReferrer = () =>
  isServer
    ? undefined
    : document.referrer.length === 0
      ? undefined
      : sanitizeUrlValue(document.referrer);

const isReferrerPrivate = () => {
  const referrerPath = isServer ? undefined : parsePathname(document.referrer || undefined);

  return referrerPath !== undefined && isPrivateAnalyticsPath(referrerPath);
};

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

const enqueuePixel = (event: MetaPixelEvent, params: PixelParams, options?: PixelOptions) => {
  const _trimmed = metaPixelQueue.length >= MAX_POSTHOG_QUEUE ? metaPixelQueue.shift() : undefined;

  metaPixelQueue.push({ event, params, options });
};

const flushPixelQueue = (fbq: FbqFn) => {
  metaPixelQueue.splice(0).forEach((entry) => {
    fbq("track", entry.event, entry.params, entry.options);
  });
};

const trackPixel = (event: MetaPixelEvent, params: PixelParams, options?: PixelOptions) => {
  const _tracked = isCurrentRoutePrivate()
    ? undefined
    : window.fbq
      ? window.fbq("track", event, params, options)
      : metaPixelCode()
        ? enqueuePixel(event, params, options)
        : undefined;
};

const enqueuePosthog = (event: string, properties: PosthogEventProperties) => {
  const _trimmed = posthogQueue.length >= MAX_POSTHOG_QUEUE ? posthogQueue.shift() : undefined;

  posthogQueue.push({ event, properties });
};

const flushPosthogQueue = (client: PosthogClient) => {
  posthogQueue.splice(0).forEach((entry) => {
    client.capture(entry.event, entry.properties);
  });
};

const capturePosthog = (event: string, properties: PosthogEventProperties) => {
  const enriched: PosthogEventProperties = isServer
    ? properties
    : {
        ...properties,
        $current_url: sanitizeUrlValue(window.location.href),
        $pathname: window.location.pathname,
        $referrer: sanitizedReferrer(),
      };

  const _captured = isCurrentRoutePrivate()
    ? undefined
    : posthogReady && window.posthog
      ? window.posthog.capture(event, enriched)
      : posthogKey()
        ? enqueuePosthog(event, enriched)
        : undefined;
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

    fbq("set", "autoConfig", false, code);
    fbq("init", code);
    flushPixelQueue(fbq);

    return fbq;
  };

  return existing ?? ensureFbq();
};

const sanitizePosthogEvent = (event: PosthogCaptureEvent | null): PosthogCaptureEvent | null => {
  const pathname = event?.properties?.$pathname ?? parsePathname(event?.properties?.$current_url);

  return event === null || (event.event === "$snapshot" && isCurrentRoutePrivate())
    ? null
    : pathname !== undefined && isPrivateAnalyticsPath(pathname)
      ? null
      : {
          ...event,
          properties: {
            ...event.properties,
            $current_url: sanitizeUrlValue(event.properties?.$current_url),
            $referrer: sanitizeUrlValue(event.properties?.$referrer),
            $referring_domain: isReferrerPrivate()
              ? undefined
              : event.properties?.$referring_domain,
          },
        };
};

const syncSessionRecording = (client: PosthogClient) =>
  isCurrentRoutePrivate() ? client.stopSessionRecording() : client.startSessionRecording();

const installPosthog = (key: string, host: string) => {
  const existingScript = document.querySelector<HTMLScriptElement>("script[data-amerik-posthog]");

  const init = () => {
    window.posthog?.init(key, {
      api_host: host,
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      capture_dead_clicks: false,
      disable_surveys: true,
      session_recording: {
        maskAllInputs: true,
      },
      capture_exceptions: {
        capture_unhandled_errors: true,
        capture_unhandled_rejections: true,
      },
      before_send: sanitizePosthogEvent,
      loaded: (client) => {
        posthogReady = true;
        syncSessionRecording(client);
        flushPosthogQueue(client);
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

const ANALYTICS_DELAY_MS = 5000;

const scheduleDeferred = (callback: () => void) => {
  let done = false;
  let timerHandle: number | undefined;

  const cleanup = () => {
    window.removeEventListener("pointerdown", trigger, { capture: true });
    window.removeEventListener("keydown", trigger, { capture: true });
    window.removeEventListener("scroll", trigger, { capture: true });
    window.removeEventListener("load", onLoad);

    const _cancelTimer = timerHandle !== undefined ? window.clearTimeout(timerHandle) : undefined;
  };

  const trigger = () => {
    const _run = done ? undefined : ((done = true), cleanup(), callback());
  };

  const onLoad = () => {
    timerHandle = window.setTimeout(trigger, ANALYTICS_DELAY_MS);
  };

  window.addEventListener("pointerdown", trigger, { capture: true, once: true, passive: true });
  window.addEventListener("keydown", trigger, { capture: true, once: true, passive: true });

  window.addEventListener("scroll", trigger, { capture: true, once: true, passive: true });

  const _ready =
    document.readyState === "complete"
      ? onLoad()
      : window.addEventListener("load", onLoad, { once: true });

  const activeBeforeHydration =
    window.scrollY > 0 || ("userActivation" in navigator && navigator.userActivation.hasBeenActive);

  const _catchUp = activeBeforeHydration ? trigger() : undefined;
};

export function Analytics() {
  const location = useLocation();
  let lastTrackedPath = "";
  let deferredScheduled = false;
  let analyticsUnlocked = false;

  const installAndTrack = (pathname: string) => {
    const isPublic = !isServer && !isPrivateAnalyticsPath(pathname);
    const code = metaPixelCode();
    const phKey = posthogKey();

    const _ph = isPublic && phKey ? installPosthog(phKey, posthogHost()) : undefined;

    const _tracked =
      isPublic && code && pathname !== lastTrackedPath
        ? ((lastTrackedPath = pathname),
          isReferrerPrivate() ? undefined : installMetaPixel(code)("track", "PageView"))
        : undefined;
  };

  createEffect(
    () => location.pathname,
    (pathname) => {
      const isPublic = !isServer && !isPrivateAnalyticsPath(pathname);
      const hasAny = Boolean(metaPixelCode() || posthogKey());

      const _recording =
        posthogReady && window.posthog ? syncSessionRecording(window.posthog) : undefined;

      const _run =
        isPublic && hasAny
          ? analyticsUnlocked
            ? installAndTrack(pathname)
            : deferredScheduled
              ? undefined
              : ((deferredScheduled = true),
                scheduleDeferred(() => {
                  analyticsUnlocked = true;
                  installAndTrack(location.pathname);
                }))
          : undefined;
    },
  );

  return null;
}
