import { IMAGE_HOST } from "@amerik/contracts";
import type { ProductForm, StoreConfigView } from "@amerik/contracts";
import { transformProps } from "@unpic/core";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";

const UB_ZONE = "Asia/Ulaanbaatar";

const PHONE_PATTERN = /^[6-9]\d{7}$/u;

const imageOrigin = `https://${IMAGE_HOST}/`;

const thousands = (amount: number) => Math.round(amount).toLocaleString("en-US");

export const money = (amount: number) => `${thousands(amount)}₮`;

export const digitsOnly = (value: string) => value.replaceAll(/\D/gu, "");

export const isValidPhone = (digits: string) => PHONE_PATTERN.test(digits);

export const formText: Record<ProductForm, string> = {
  softgel: "Зөөлөн капсул",
  capsule: "Капсул",
  tablet: "Шахмал",
  chewable: "Зажилдаг шахмал",
  gummy: "Гамми",
  lozenge: "Хөхдөг шахмал",
  powder: "Нунтаг",
  liquid: "Шингэн",
  drops: "Дусал",
  other: "Бусад",
};

export const imageUrl = (url: string, width: number): string => {
  const result = url.startsWith(imageOrigin)
    ? `${imageOrigin}cdn-cgi/image/width=${width},quality=82,format=auto/${url.slice(imageOrigin.length)}`
    : url.startsWith("/img/")
      ? `/cdn-cgi/image/width=${width},quality=82,format=auto${url}`
      : transformProps({ src: url, width, aspectRatio: 1, layout: "constrained" }).src;

  return result === undefined ? url : String(result);
};

export const devImageFallback = (url: string) => url;

export const imageSrcset = (url: string, baseWidth: number) =>
  url.startsWith("/img/")
    ? undefined
    : [1, 2].map((density) => `${imageUrl(url, baseWidth * density)} ${density}x`).join(", ");

export const bundleDiscountPct = (quantity: number, config: StoreConfigView) =>
  quantity >= 3 ? config.bundle3DiscountPct : quantity === 2 ? config.bundle2DiscountPct : 0;

export const roundTo50 = (amount: number) => Math.round(amount / 50) * 50;

export const bundleQuote = (unitPrice: number, quantity: number, config: StoreConfigView) => {
  const full = unitPrice * quantity;
  const discountPct = bundleDiscountPct(quantity, config);
  const total = roundTo50(full * (1 - discountPct / 100));
  const saved = full - total;

  return { full, total, saved, discountPct };
};

export const formatCutoffTime = (config: StoreConfigView) => {
  const hh = String(config.cutoffHourUb).padStart(2, "0");
  const mm = String(config.cutoffMinuteUb).padStart(2, "0");

  return `${hh}:${mm}`;
};

export const isBeforeCutoff = (config: StoreConfigView, now: Date) => {
  const parts = DateTime.toParts(DateTime.makeZonedUnsafe(now, { timeZone: UB_ZONE }));
  const nowMinutes = parts.hour * 60 + parts.minute;
  const cutoffMinutes = config.cutoffHourUb * 60 + config.cutoffMinuteUb;

  return nowMinutes < cutoffMinutes;
};

export const productStockState = (stock: number | null) =>
  stock !== null && stock <= 0
    ? ("out" as const)
    : stock !== null && stock <= 3
      ? ("low" as const)
      : ("in" as const);

export const stockLabel = (stock: number | null) =>
  Match.value(productStockState(stock)).pipe(
    Match.when("out", () => "Дууссан"),
    Match.when("low", () => `Сүүлийн ${stock ?? 0} ш`),
    Match.when("in", () => (stock === null ? "Бэлэн" : `Бэлэн · ${stock} ш`)),
    Match.exhaustive,
  );

export const failureText = (
  cause: Cause.Cause<{ readonly _tag: string }>,
  fallback = "Алдаа гарлаа. Дахин оролдоно уу.",
) =>
  Option.match(Cause.findErrorOption(cause), {
    onNone: () => fallback,
    onSome: (error) =>
      Match.value(error).pipe(
        Match.tag("StoreProductNotFound", () => "Бүтээгдэхүүн олдсонгүй."),
        Match.tag("ProductUnavailable", () => "Энэ бүтээгдэхүүн одоогоор боломжгүй байна."),
        Match.tag("RpcClientError", () => "Интернэт холболтоо шалгана уу."),
        Match.orElse(() => fallback),
      ),
  });

export const offline = (cause: Cause.Cause<{ readonly _tag: string }>) =>
  Option.exists(Cause.findErrorOption(cause), Predicate.isTagged("RpcClientError"));
