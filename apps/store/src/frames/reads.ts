import { query } from "@solidjs/router";
import type { JSX } from "@solidjs/web";

import type { CatalogFrameInput } from "./catalog-frame";
import { catalogFrame, catalogResultsFrame } from "./catalog-frame";
import { productDetailFrame } from "./product-detail-frame";
import { menuShelves } from "./store-actions";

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

export const readCatalogResults = query(catalogResultsFrame, "catalog-results");

export const readMenuShelves = query(menuShelves, "menu-shelves");

export const readProductFrame = query(productDetailFrame, "product-frame");

const BACK_KEEPS_MS = 300_000;

const BACK_KEEPS_PAGES = 8;

type Frame = (slots: never) => JSX.Element;

type FrameRead<Input> = {
  (input: Input): Promise<Frame>;
  keyFor: (input: Input) => string;
};

const seen = new Map<string, { readonly at: number; readonly frame: Frame }>();

export const forgetFrames = () => seen.clear();

const remember = (key: string, frame: Frame) => {
  seen.delete(key);
  seen.set(key, { at: performance.now(), frame });

  [...seen.keys()].slice(0, -BACK_KEEPS_PAGES).forEach((old) => seen.delete(old));
};

const land = async <Input>(read: FrameRead<Input>, input: Input, back: boolean) => {
  const key = read.keyFor(input);
  const last = back ? seen.get(key) : undefined;

  return last && performance.now() - last.at < BACK_KEEPS_MS
    ? query.set(key, last.frame)
    : remember(key, await read(input));
};

export const landPage = (to: string, back: boolean) => {
  const url = new URL(to, window.location.origin);
  const [, kind, slug] = url.pathname.split("/");
  const shelf = shelfInput(url, kind === "c" ? slug : undefined, kind === "b" ? slug : undefined);
  const searchQuery = url.searchParams.get("q")?.trim();

  return Promise.all(
    kind === "p"
      ? [land(readProductFrame, slug ?? "", back)]
      : [
          land(readCatalogFrame, shelf, back),
          ...(searchQuery ? [land(readCatalogResults, { ...shelf, searchQuery }, back)] : []),
        ],
  ).then(
    () => true,
    () => false,
  );
};
