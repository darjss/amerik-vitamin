import { readDevice, writeDevice } from "./device-store";
import { SHORTEST_SEARCH } from "./search-words";

const RECENT_KEY = "amerik.searches.v1";

const KEPT = 6;

export const recentSearches = () => {
  const stored = readDevice(RECENT_KEY);

  return Array.isArray(stored)
    ? stored.flatMap((entry) => (entry?.constructor === String ? [String(entry)] : []))
    : [];
};

export const rememberSearch = (query: string) =>
  query.length < SHORTEST_SEARCH
    ? undefined
    : writeDevice(
        RECENT_KEY,
        JSON.stringify(
          [query, ...recentSearches().filter((entry) => entry !== query)].slice(0, KEPT),
        ),
      );

export const clearSearches = () => writeDevice(RECENT_KEY, "[]");
