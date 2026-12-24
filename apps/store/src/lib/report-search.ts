import { logSearch } from "../frames/search-actions";
import { asText, readDevice, writeDevice } from "./device-store";
import { SHORTEST_SEARCH } from "./search-words";

const SEARCHER_KEY = "amerik.searcher.v1";

const reported = new Set<string>();

const report = async (query: string) => {
  reported.add(query);

  try {
    await logSearch({ query, visitorId: searcherId() });
  } catch {
    reported.delete(query);
  }
};

const searcherId = () => {
  const id = asText(readDevice(SEARCHER_KEY)) ?? crypto.randomUUID();

  writeDevice(SEARCHER_KEY, JSON.stringify(id));

  return id;
};

export const reportSearch = (query: string) =>
  query.length < SHORTEST_SEARCH || reported.has(query) ? undefined : void report(query);
