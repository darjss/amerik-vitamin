import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";

import { clock } from "./clock";

const zone = "Asia/Ulaanbaatar";

const WEEKDAYS = ["Ням", "Даваа", "Мягмар", "Лхагва", "Пүрэв", "Баасан", "Бямба"];

const day = (date: Date) => {
  const parts = DateTime.toParts(DateTime.makeZonedUnsafe(date, { timeZone: zone }));

  return { ...parts, utc: Date.UTC(parts.year, parts.month - 1, parts.day) };
};

const DAY_MS = 86_400_000;

export const daysBetween = (date: Date, now: Date) => (day(now).utc - day(date).utc) / DAY_MS;

export const when = (date: Date, now: Date) =>
  Match.value(daysBetween(date, now)).pipe(
    Match.when(0, () => clock.format(date)),
    Match.when(1, () => "Өчигдөр"),
    Match.orElse(() => {
      const { month, day: dayOfMonth } = day(date);

      return `${month}/${dayOfMonth}`;
    }),
  );

export const dayTitle = (date: Date, now: Date) =>
  Match.value(daysBetween(date, now)).pipe(
    Match.when(0, () => "Өнөөдөр"),
    Match.when(1, () => "Өчигдөр"),
    Match.orElse(() => {
      const { weekDay, month, day: dayOfMonth } = day(date);

      return `${WEEKDAYS[weekDay]} ${month}/${dayOfMonth}`;
    }),
  );

export const longDate = (date: Date) => {
  const { weekDay, month, day: dayOfMonth } = day(date);

  return { weekday: WEEKDAYS[weekDay], date: `${month}-р сарын ${dayOfMonth}` };
};

export const outOfReach = (cause: Cause.Cause<{ readonly _tag: string }>) =>
  Option.exists(
    Cause.findErrorOption(cause),
    Predicate.or(Predicate.isTagged("RpcClientError"), Predicate.isTagged("Unauthorized")),
  );
