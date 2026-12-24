export const SHORTEST_SEARCH = 2;

export const searchWords = (written: string | null | undefined) => {
  const words = written?.trim() ?? "";

  return words.length < SHORTEST_SEARCH ? "" : words;
};
