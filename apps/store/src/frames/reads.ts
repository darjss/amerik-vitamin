import { query } from "@solidjs/router";

import type { CatalogFrameInput } from "./catalog-frame";
import { catalogFrame } from "./catalog-frame";
import { productDetailFrame } from "./product-detail-frame";
import { shelfPhotos } from "./store-actions";

export const shelfInput = (
  place: { readonly search: string },
  category?: string,
  brand?: string,
): CatalogFrameInput => {
  const asked = new URLSearchParams(place.search);

  return {
    activeCategorySlug: category ?? null,
    activeBrandSlug: brand ?? null,
    page: Number(asked.get("page") ?? 1),
    sort: asked.get("sort"),
  };
};

export const readCatalogFrame = query(catalogFrame, "catalog-frame");

export const readShelfPhotos = query(shelfPhotos, "shelf-photos");

export const readProductFrame = query(productDetailFrame, "product-frame");

const BACK_KEEPS_MS = 300_000;

const BACK_KEEPS_PAGES = 8;

const seen = new Map<string, { readonly at: number; readonly reuse: () => void }>();

export const forgetFrames = () => seen.clear();

const remember = (key: string, reuse: () => void) => {
  const now = performance.now();

  seen.delete(key);
  seen.set(key, { at: now, reuse });

  const extra = seen.size - BACK_KEEPS_PAGES;

  [...seen]
    .filter(([, page], index) => index < extra || now - page.at >= BACK_KEEPS_MS)
    .forEach(([old]) => seen.delete(old));
};

const land = <Frame>(
  key: string,
  back: boolean,
  read: () => Promise<Frame>,
  reuse: (frame: Frame) => void,
) => {
  const last = back ? seen.get(key) : undefined;

  return last && performance.now() - last.at < BACK_KEEPS_MS
    ? (last.reuse(), Promise.resolve(true))
    : read().then(
        (frame) => {
          remember(key, () => reuse(frame));

          return true;
        },
        () => false,
      );
};

const landCatalog = (input: CatalogFrameInput, back: boolean) => {
  const key = readCatalogFrame.keyFor(input);

  return land(
    key,
    back,
    () => readCatalogFrame(input),
    (frame) => query.set(key, frame),
  );
};

const landProduct = (slug: string, back: boolean) => {
  const key = readProductFrame.keyFor(slug);

  return land(
    key,
    back,
    () => readProductFrame(slug),
    (frame) => query.set(key, frame),
  );
};

export const landPage = (to: string, back: boolean) => {
  const url = new URL(to, window.location.origin);
  const [, kind = "", slug] = url.pathname.split("/");

  return kind === "p"
    ? landProduct(slug ?? "", back)
    : landCatalog(
        shelfInput(url, kind === "c" ? slug : undefined, kind === "b" ? slug : undefined),
        back,
      );
};
