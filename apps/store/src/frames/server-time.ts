import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import type { CutoffConfig } from "../lib/store-format";

const UB_ZONE = "Asia/Ulaanbaatar";

export const isBeforeCutoffNow = (config: CutoffConfig): boolean => {
  const parts = DateTime.toParts(DateTime.setZoneNamedUnsafe(DateTime.nowUnsafe(), UB_ZONE));
  const nowMinutes = parts.hour * 60 + parts.minute;
  const cutoffMinutes = config.cutoffHourUb * 60 + config.cutoffMinuteUb;

  return nowMinutes < cutoffMinutes;
};

export const isIsoExpiredNow = (expiresAt: string | null) =>
  Effect.map(DateTime.now, (now) =>
    Option.exists(
      Option.flatMap(Option.fromNullOr(expiresAt), DateTime.make),
      DateTime.isLessThanOrEqualTo(now),
    ),
  );
