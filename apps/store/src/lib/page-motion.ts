import { onSettled, runWithOwner } from "solid-js";

import "./page-motion.css";

const SETTLE_WITHIN_MS = 200;

const START_WITHIN_MS = 400;

const DOUBLE_TAP = { ms: 350, px: 24 };

type Move = {
  readonly to: string;
  readonly from: string;
  readonly back: boolean;
  readonly link?: HTMLAnchorElement;
  readonly go: () => void;
};

let moving: ViewTransition | undefined;

let lastTap = { x: 0, y: 0, at: Number.NEGATIVE_INFINITY };

let tapWaiting = false;

let swiped = false;

const named = new Set<HTMLElement>();

const productSlug = (path: string) => /^\/p\/([^/?#]+)/u.exec(path)?.[1];

const onScreen = (element: HTMLElement) => {
  const box = element.getBoundingClientRect();

  return box.width > 0 && box.bottom > 0 && box.top < window.innerHeight;
};

const visible = (selector: string) =>
  [...document.querySelectorAll<HTMLElement>(selector)].find(onScreen);

const galleryPhoto = () => visible('[data-photo="gallery"]');

const cardPhoto = (slug: string) => visible(`a[href="/p/${CSS.escape(slug)}"] [data-photo]`);

const photoBeside = (link: HTMLAnchorElement) => {
  const photo = (link.closest("article") ?? link).querySelector<HTMLElement>("[data-photo]");

  return photo && onScreen(photo) ? photo : undefined;
};

const growing = (photo: HTMLElement | undefined) => {
  const src = photo?.querySelector("img")?.currentSrc;

  const arriving = () => {
    const gallery = galleryPhoto();

    const _placeholder = src
      ? gallery
          ?.querySelector<HTMLElement>("span")
          ?.style.setProperty("--card-photo", `url("${src}")`)
      : undefined;

    return gallery;
  };

  return { leaving: photo, arriving };
};

const photosFor = (move: Move) => {
  const opens = productSlug(move.to);
  const closes = move.back ? productSlug(move.from) : undefined;

  return closes
    ? { leaving: galleryPhoto(), arriving: () => cardPhoto(closes) }
    : growing(opens ? (move.link ? photoBeside(move.link) : cardPhoto(opens)) : undefined);
};

const cardAround = (element: HTMLElement | undefined) =>
  element?.closest<HTMLElement>(".product-card");

const clearNames = () => {
  named.forEach((element) => {
    element.style.removeProperty("view-transition-name");
    cardAround(element)?.style.removeProperty("content-visibility");
  });
  named.clear();
};

const nameParts = (photo: HTMLElement | undefined) => {
  clearNames();
  cardAround(photo)?.style.setProperty("content-visibility", "visible");

  const parts = {
    "page-photo": photo,
    "page-header": visible("header.sticky"),
    "page-bar": visible("[data-page-bar]"),
  };

  Object.entries(parts).forEach(([name, element]) => {
    const _named = element
      ? (element.style.setProperty("view-transition-name", name), named.add(element))
      : undefined;
  });
};

const finishBarRise = () =>
  document
    .querySelector("[data-page-bar]")
    ?.getAnimations()
    .forEach((animation) => animation.finish());

const settled = () =>
  Promise.race([
    new Promise<boolean>((resolve) => {
      runWithOwner(null, () => onSettled(() => resolve(true)));
    }),
    new Promise<boolean>((resolve) => setTimeout(resolve, SETTLE_WITHIN_MS, false)),
  ]);

const canAnimate = (move: Move) =>
  "startViewTransition" in document &&
  document.visibilityState === "visible" &&
  !(move.back && (swiped || move.to === move.from)) &&
  !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const animate = (move: Move) => {
  const { leaving, arriving } = photosFor(move);

  nameParts(leaving);

  const transition = document.startViewTransition(async () => {
    clearNames();
    move.go();

    const landed = await settled();

    return moving !== transition
      ? undefined
      : landed
        ? (nameParts(leaving ? arriving() : undefined), finishBarRise())
        : transition.skipTransition();
  });

  const finish = () => (moving === transition ? ((moving = undefined), clearNames()) : undefined);

  moving = transition;
  setTimeout(move.go, START_WITHIN_MS);
  void Promise.allSettled([
    transition.ready,
    transition.updateCallbackDone,
    transition.finished,
  ]).then(finish);
};

export const play = (move: Move) => {
  try {
    return canAnimate(move) ? animate(move) : move.go();
  } catch {
    clearNames();

    return move.go();
  }
};

const isDoubleTap = (event: MouseEvent) =>
  event.timeStamp - lastTap.at < DOUBLE_TAP.ms &&
  Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < DOUBLE_TAP.px;

const endMotion = (event: PointerEvent) => {
  tapWaiting =
    moving !== undefined && event.target === document.documentElement && !isDoubleTap(event);

  return tapWaiting ? moving?.skipTransition() : undefined;
};

const passTap = (event: MouseEvent) => {
  const covered = tapWaiting && event.target === document.documentElement;

  tapWaiting = false;

  return covered
    ? (event.stopImmediatePropagation(),
      void document
        .elementFromPoint(event.clientX, event.clientY)
        ?.dispatchEvent(new MouseEvent("click", event)))
    : void (lastTap = { x: event.clientX, y: event.clientY, at: event.timeStamp });
};

window.addEventListener("popstate", (event) => {
  swiped = event.hasUAVisualTransition;
});

window.addEventListener("pointerdown", endMotion, true);

window.addEventListener("click", passTap, true);
