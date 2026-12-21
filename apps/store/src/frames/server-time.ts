import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import * as Option from "effect/Option";

import type { CutoffConfig } from "../lib/store-format";

const UB_ZONE = "Asia/Ulaanbaatar";

export const isBeforeCutoffNow = (config: CutoffConfig) =>
  Effect.map(DateTime.now, (now) => {
    const parts = DateTime.toParts(DateTime.setZoneNamedUnsafe(now, UB_ZONE));
    const nowMinutes = parts.hour * 60 + parts.minute;
    const cutoffMinutes = config.cutoffHourUb * 60 + config.cutoffMinuteUb;

    return nowMinutes < cutoffMinutes;
  });

export const isIsoExpiredNow = (expiresAt: string | null) =>
  Effect.map(DateTime.now, (now) => {
    const parsed = expiresAt === null ? Option.none() : DateTime.make(expiresAt);

    return Option.match(parsed, {
      onNone: () => false,
      onSome: (deadline) => DateTime.isLessThanOrEqualTo(deadline, now),
    });
  });

export const serverFailureText = (
  cause: Cause.Cause<{ readonly _tag: string }>,
  fallback = "Алдаа гарлаа. Дахин оролдоно уу.",
) =>
  Option.match(Cause.findErrorOption(cause), {
    onNone: () => fallback,
    onSome: (error) =>
      Match.value(error).pipe(
        Match.tag("StoreProductNotFound", () => "Бүтээгдэхүүн олдсонгүй."),
        Match.tag("ProductUnavailable", () => "Зарим бүтээгдэхүүн одоогоор боломжгүй байна."),
        Match.tag("InvalidOrder", () => "Захиалгын мэдээлэл буруу байна. Сагсаа шалгана уу."),
        Match.tag(
          "PaymentLinkNotFound",
          () => "Төлбөрийн холбоос олдсонгүй эсвэл хугацаа дууссан.",
        ),
        Match.tag(
          "QPayUnavailable",
          () => "QPay түр ажиллахгүй байна. Доорх Хаан банкны дансаар шилжүүлнэ үү.",
        ),
        Match.tag("SchemaError", () => "Мэдээллээ зөв бөглөнө үү."),
        Match.tag("RpcClientError", () => "Интернэт холболтоо шалгана уу."),
        Match.orElse(() => fallback),
      ),
  });
