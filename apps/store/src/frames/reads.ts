import { query } from "@solidjs/router";

import type { CatalogFrameInput } from "./catalog-frame";
import { catalogFrame } from "./catalog-frame";
import { productDetailFrame } from "./product-detail-frame";
import { shelfPhotos } from "./store-actions";

export const readCatalogFrame = query(catalogFrame, "catalog-frame");

export const readShelfPhotos = query(shelfPhotos, "shelf-photos");

export const readProductFrame = query(productDetailFrame, "product-frame");

const BACK_KEEPS_MS = 300_000;

const seen = new Map<string, { readonly at: number; readonly reuse: () => void }>();

export const forgetFrames = () => seen.clear();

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
          seen.set(key, { at: performance.now(), reuse: () => reuse(frame) });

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
  const [, kind = "", slug = null] = url.pathname.split("/");

  return kind === "p"
    ? landProduct(slug ?? "", back)
    : landCatalog(
        {
          activeCategorySlug: kind === "c" ? slug : null,
          activeBrandSlug: kind === "b" ? slug : null,
          page: Number(url.searchParams.get("page") ?? 1),
        },
        back,
      );
};
