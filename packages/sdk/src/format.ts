import { IMAGE_HOST } from "@amerik/contracts";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";

const zone = "Asia/Ulaanbaatar";

export const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: zone,
  hour: "2-digit",
  minute: "2-digit",
});

const WEEKDAYS = ["Ням", "Даваа", "Мягмар", "Лхагва", "Пүрэв", "Баасан", "Бямба"];

export const thousands = (amount: number) => amount.toLocaleString("en-US");

export const money = (amount: number) => `${thousands(amount)}₮`;

export const mnt = money;

const imageOrigin = `https://${IMAGE_HOST}/`;

export const imageUrl = (url: string, width: number) =>
  url.startsWith(imageOrigin)
    ? `${imageOrigin}cdn-cgi/image/width=${width},format=auto,quality=80/${url.slice(imageOrigin.length)}`
    : url;

export const sized = imageUrl;

export const imageSrcset = (url: string, width: number) =>
  [1, 2, 3].map((density) => `${imageUrl(url, width * density)} ${density}x`).join(", ");

export const srcset = imageSrcset;

export const devImageFallback = (url: string) =>
  url.startsWith(imageOrigin) ? `/img/${url.slice(imageOrigin.length)}` : url;

export const phone = (digitsValue: string) => digitsValue.replace(/^(\d{4})(\d{4})$/u, "$1 $2");

export const digits = (text: string) => text.replaceAll(/\D/gu, "");

export const matches = (product: { brand: string; name: string; nameMn: string }, query: string) =>
  `${product.brand} ${product.name} ${product.nameMn}`
    .toLowerCase()
    .includes(query.trim().toLowerCase());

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

export const dayRange = (from: string, to: string) => {
  const short = (isoDay: string) => {
    const [, month, dayOfMonth] = isoDay.split("-").map(Number);

    return `${month}/${dayOfMonth}`;
  };

  return from === to ? short(from) : `${short(from)}–${short(to)}`;
};

export const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

export const longDate = (date: Date) => {
  const { weekDay, month, day: dayOfMonth } = day(date);

  return { weekday: WEEKDAYS[weekDay], date: `${month}-р сарын ${dayOfMonth}` };
};

export const failureText = (
  cause: Cause.Cause<{ readonly _tag: string }>,
  fallback = "Болсонгүй. Дахин оролдоно уу.",
) =>
  Option.match(Cause.findErrorOption(cause), {
    onNone: () => fallback,
    onSome: (error) =>
      Match.value(error).pipe(
        Match.tag("Unauthorized", () => "Дахин нэвтэрнэ үү."),
        Match.tag("WrongOrderStatus", () => "Захиалга аль хэдийн өөрчлөгдсөн байна."),
        Match.tag("NothingOpen", () => "Энэ бараа аль хэдийн тоологдсон байна."),
        Match.tag("BatchNotFound", () => "Ачаа өөрчлөгдсөн байна. Ачаа хэсгээс дахин нээнэ үү."),
        Match.tag("RpcClientError", () => "Интернэт тасарсан. Дахин оролдоно уу."),
        Match.orElse(() => fallback),
      ),
  });

export const offline = (cause: Cause.Cause<{ readonly _tag: string }>) =>
  Option.exists(Cause.findErrorOption(cause), Predicate.isTagged("RpcClientError"));
