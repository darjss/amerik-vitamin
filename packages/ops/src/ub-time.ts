import * as DateTime from "effect/DateTime";

const UB_OFFSET_MS = 8 * 60 * 60 * 1000;

const MS_PER_DAY = 86_400_000;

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

export const ubIsoWeek = (utc: DateTime.Utc): string => {
  const parts = DateTime.toParts(toUbZoned(utc));

  const calendarDateUtc = DateTime.makeUnsafe({
    year: parts.year,
    month: parts.month,
    day: parts.day,
  });

  const isoDayOfWeek = ((DateTime.toPartsUtc(calendarDateUtc).weekDay + 6) % 7) + 1;
  const thursday = DateTime.add(calendarDateUtc, { days: 4 - isoDayOfWeek });
  const thursdayParts = DateTime.toPartsUtc(thursday);
  const jan1 = DateTime.makeUnsafe({ year: thursdayParts.year, month: 1, day: 1 });

  const dayOfYear =
    Math.round((DateTime.toEpochMillis(thursday) - DateTime.toEpochMillis(jan1)) / MS_PER_DAY) + 1;

  const isoWeekNumber = Math.ceil(dayOfYear / 7);

  return `${thursdayParts.year}-W${String(isoWeekNumber).padStart(2, "0")}`;
};

export const formatTugrik = (amount: number): string =>
  `${Math.round(amount).toLocaleString("en-US")}₮`;

export const roundToOneDecimal = (value: number): number => Math.round(value * 10) / 10;

export const roundToTwoDecimals = (value: number): number => Math.round(value * 100) / 100;
