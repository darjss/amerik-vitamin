import { readString, toEntryMap, type JsonValue } from "./device-store";

export type SearchPlace = {
  readonly query: string;
  readonly strength: string | null;
  readonly top: number;
};

export const readSearchPlace = (): SearchPlace | undefined => {
  const state: JsonValue | undefined = window.history.state;
  const place = toEntryMap(toEntryMap(state)?.get("search"));

  return place
    ? {
        query: readString(place, "query") ?? "",
        strength: readString(place, "strength") ?? null,
        top: Number(place.get("top") ?? 0),
      }
    : undefined;
};

export const saveSearchPlace = (change: Partial<SearchPlace>) => {
  const place = readSearchPlace();

  return place
    ? window.history.replaceState({ ...window.history.state, search: { ...place, ...change } }, "")
    : undefined;
};
