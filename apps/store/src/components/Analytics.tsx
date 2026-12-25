import type { ProductId } from "@amerik/contracts";
import { useLocation } from "@solidjs/router";
import { isServer } from "@solidjs/web";
import { createEffect, onSettled } from "solid-js";

import type { FailedStep, FailedTag } from "../lib/report-failure";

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
  readonly capture_performance: boolean;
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

type MetaPixelEvent = "AddToCart" | "InitiateCheckout" | "ViewContent";

type QueuedPosthogEvent = {
  readonly event: string;
  readonly properties: PosthogEventProperties;
};

type QueuedPixelEvent = {
  readonly event: MetaPixelEvent;
  readonly params: PixelParams;
};

const PRIVATE_PATH_RE = /^\/(?:_internal\/|checkout|pay(?:\/|$)|order(?:\/|$)|_server|rpc)/u;

const MAX_POSTHOG_QUEUE = 50;

const posthogQueue: Array<QueuedPosthogEvent> = [];

const metaPixelQueue: Array<QueuedPixelEvent> = [];

let posthogReady = false;

const isPrivateAnalyticsPath = (pathname: string) => PRIVATE_PATH_RE.test(pathname);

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

const sanitizedReferrer = () => (isServer ? undefined : sanitizeUrlValue(document.referrer));

const isReferrerPrivate = () => {
  const referrerPath = isServer ? undefined : parsePathname(document.referrer);

  return referrerPath !== undefined && isPrivateAnalyticsPath(referrerPath);
};

const readEnvString = (value: string | undefined) => value?.trim() || undefined;

const metaPixelCode = () => readEnvString(import.meta.env.VITE_META_PIXEL_ID);

const posthogKey = () => readEnvString(import.meta.env.VITE_POSTHOG_KEY);

const posthogHost = () =>
  readEnvString(import.meta.env.VITE_POSTHOG_HOST) ?? "https://us.i.posthog.com";

const posthogAssetUrl = (host: string) =>
  `https://${host.includes("eu.i.posthog.com") ? "eu" : "us"}-assets.i.posthog.com/static/array.js`;

const enqueue = <A,>(queue: Array<A>, entry: A) => {
  const _trimmed = queue.length >= MAX_POSTHOG_QUEUE ? queue.shift() : undefined;

  queue.push(entry);
};

const flush = <A,>(queue: Array<A>, send: (entry: A) => void) => {
  queue.splice(0).forEach(send);
};

const trackPixel = (
  event: MetaPixelEvent,
  params: Omit<PixelParams, "content_type" | "currency">,
) => {
  const full: PixelParams = { ...params, content_type: "product", currency: "MNT" };

  const _tracked = isCurrentRoutePrivate()
    ? undefined
    : window.fbq
      ? window.fbq("track", event, full)
      : metaPixelCode()
        ? enqueue(metaPixelQueue, { event, params: full })
        : undefined;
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
        ? enqueue(posthogQueue, { event, properties: enriched })
        : undefined;
};

export const trackViewContent = (product: {
  readonly id: ProductId;
  readonly name: string;
  readonly price: number;
  readonly slug: string;
}) => {
  trackPixel("ViewContent", { content_ids: [product.id], value: product.price });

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
  const value = item.price * item.quantity;

  trackPixel("AddToCart", {
    content_ids: [item.id],
    contents: [{ id: item.id, quantity: item.quantity }],
    num_items: item.quantity,
    value,
  });

  capturePosthog("add_to_cart", {
    product_id: item.id,
    product_name: item.name,
    product_price: item.price,
    quantity: item.quantity,
    value,
  });
};

export const trackInitiateCheckout = (payload: {
  readonly items: ReadonlyArray<PixelContent>;
  readonly value: number;
}) => {
  const numItems = payload.items.reduce((sum, item) => sum + item.quantity, 0);

  trackPixel("InitiateCheckout", {
    content_ids: payload.items.map((item) => item.id),
    contents: payload.items,
    num_items: numItems,
    value: payload.value,
  });

  capturePosthog("initiate_checkout", {
    num_items: numItems,
    value: payload.value,
  });
};

const loadScript = (src: string, onLoad?: () => void) => {
  const script = document.createElement("script");
  script.async = true;
  script.src = src;
  const _hook = onLoad ? script.addEventListener("load", onLoad, { once: true }) : undefined;
  document.head.appendChild(script);

  return script;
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

    loadScript("https://connect.facebook.net/en_US/fbevents.js");

    fbq("set", "autoConfig", false, code);
    fbq("init", code);
    flush(metaPixelQueue, (entry) => fbq("track", entry.event, entry.params));

    return fbq;
  };

  return existing ?? ensureFbq();
};

const sanitizePosthogEvent = (event: PosthogCaptureEvent | null): PosthogCaptureEvent | null => {
  const props = event?.properties;
  const pathname = props?.$pathname ?? parsePathname(props?.$current_url);

  return event === null ||
    (event.event === "$snapshot" && isCurrentRoutePrivate()) ||
    (pathname !== undefined && isPrivateAnalyticsPath(pathname))
    ? null
    : {
        ...event,
        properties: {
          ...props,
          $current_url: sanitizeUrlValue(props?.$current_url),
          $referrer: sanitizeUrlValue(props?.$referrer),
          $referring_domain: isReferrerPrivate() ? undefined : props?.$referring_domain,
        },
      };
};

const syncSessionRecording = (client: PosthogClient, pathname = window.location.pathname) =>
  isServer || isPrivateAnalyticsPath(pathname)
    ? client.stopSessionRecording()
    : client.startSessionRecording();

const installPosthog = (key: string, host: string) => {
  const init = () => {
    window.posthog?.init(key, {
      api_host: host,
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      capture_dead_clicks: false,
      capture_performance: false,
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
        flush(posthogQueue, (entry) => client.capture(entry.event, entry.properties));
      },
    });
  };

  const _installed = document.querySelector("script[data-amerik-posthog]")
    ? undefined
    : (loadScript(posthogAssetUrl(host), init).dataset.amerikPosthog = "true");
};

const ANALYTICS_DELAY_MS = 5000;

const SCROLL_DELAY_MS = 500;

const INTERACTION_DELAY_MS = 2500;

const scheduleDeferred = (callback: () => void) => {
  const controller = new AbortController();
  const listener = { capture: true, once: true, passive: true, signal: controller.signal };
  let done = false;
  let timerHandle: number | undefined;
  let deadline = Infinity;

  const trigger = () => {
    const _run = done
      ? undefined
      : ((done = true), controller.abort(), window.clearTimeout(timerHandle), callback());
  };

  const schedule = (delayMs: number) => {
    const nextDeadline = performance.now() + delayMs;

    const _armed =
      !done && nextDeadline < deadline
        ? (window.clearTimeout(timerHandle),
          (deadline = nextDeadline),
          (timerHandle = window.setTimeout(trigger, delayMs)))
        : undefined;
  };

  const onInteraction = () => schedule(INTERACTION_DELAY_MS);
  const onScroll = () => schedule(SCROLL_DELAY_MS);
  const onLoad = () => schedule(ANALYTICS_DELAY_MS);

  window.addEventListener("pointerdown", onInteraction, listener);
  window.addEventListener("keydown", onInteraction, listener);
  window.addEventListener("scroll", onScroll, listener);

  const _ready =
    document.readyState === "complete"
      ? onLoad()
      : window.addEventListener("load", onLoad, { once: true, signal: controller.signal });

  const _catchUp =
    window.scrollY > 0
      ? onScroll()
      : "userActivation" in navigator && navigator.userActivation.hasBeenActive
        ? onInteraction()
        : undefined;
};

export const report = (step: FailedStep, tag: FailedTag) =>
  void import("../lib/report-failure").then(
    ({ reportFailure }) => reportFailure(posthogKey(), posthogHost(), step, tag),
    console.warn,
  );

const reportUncaught = () => report("script", "Uncaught");

export function Analytics() {
  const location = useLocation();

  onSettled(() => {
    window.addEventListener("error", reportUncaught);
    window.addEventListener("unhandledrejection", reportUncaught);
  });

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
        posthogReady && window.posthog ? syncSessionRecording(window.posthog, pathname) : undefined;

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
