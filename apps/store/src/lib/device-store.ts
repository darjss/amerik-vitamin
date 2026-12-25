import { isServer } from "@solidjs/web";

type JsonPrimitive = string | number | boolean | null;

export const UNPAID_KEY = "amerik.unpaid.v1";

export type JsonValue = JsonPrimitive | Array<JsonValue> | { [key: string]: JsonValue };

export const toEntryMap = (value: JsonValue | undefined) =>
  value !== null &&
  value !== undefined &&
  !Array.isArray(value) &&
  Object.getPrototypeOf(value) === Object.prototype
    ? new Map<string, JsonValue>(Object.entries(value))
    : undefined;

export const asText = (value: JsonValue | undefined) =>
  value?.constructor === String ? (value as string) : undefined;

export const readString = (map: Map<string, JsonValue>, key: string) => asText(map.get(key));

export const readList = <A>(
  value: JsonValue | undefined,
  decode: (entry: JsonValue) => A | undefined,
): Array<A> =>
  Array.isArray(value)
    ? value.flatMap((entry) => {
        const item = decode(entry);

        return item === undefined ? [] : [item];
      })
    : [];

export const readFiniteNumber = (map: Map<string, JsonValue>, key: string) => {
  const value = map.get(key);

  return Number.isFinite(value) ? Number(value) : undefined;
};

export const readDevice = (key: string): JsonValue | undefined => {
  try {
    const raw = isServer ? null : window.localStorage.getItem(key);
    const parsed: JsonValue | undefined = raw === null ? undefined : JSON.parse(raw);

    return parsed;
  } catch {
    return undefined;
  }
};

export const writeDevice = (key: string, serialized: string) => {
  try {
    const _saved = isServer ? undefined : window.localStorage.setItem(key, serialized);
  } catch {
    return;
  }
};

export const hasUnpaidOrders = () => {
  const stored = readDevice(UNPAID_KEY);

  return Array.isArray(stored) && stored.length > 0;
};
