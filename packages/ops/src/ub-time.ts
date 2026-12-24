import * as DateTime from "effect/DateTime";

const UB_OFFSET_MS = 8 * 60 * 60 * 1000;

export const toUbZoned = (utc: DateTime.Utc): DateTime.Zoned =>
  DateTime.setZoneOffset(utc, UB_OFFSET_MS);

export const ubTodayStart = (utc: DateTime.Utc): DateTime.Zoned =>
  DateTime.startOf(toUbZoned(utc), "day");

export const ubYesterdayWindow = (utc: DateTime.Utc) => {
  const todayStartUb = ubTodayStart(utc);
  const yesterdayStartUb = DateTime.subtract(todayStartUb, { days: 1 });

  return {
    ubDate: DateTime.formatIsoDate(yesterdayStartUb),
    windowStartUtc: DateTime.toDateUtc(yesterdayStartUb),
    windowEndUtc: DateTime.toDateUtc(todayStartUb),
  };
};

export const formatTugrik = (amount: number): string =>
  `${Math.round(amount).toLocaleString("en-US")}₮`;

export const roundToOneDecimal = (value: number): number => Math.round(value * 10) / 10;

export const roundToTwoDecimals = (value: number): number => Math.round(value * 100) / 100;
