import type { StoreConfigView } from "@amerik/contracts";
import * as DateTime from "effect/DateTime";

const UB_ZONE = "Asia/Ulaanbaatar";

const twoDigits = (value: number) => String(value).padStart(2, "0");

export const cutoffOf = (
  now: Date,
  { cutoffHourUb, cutoffMinuteUb }: Pick<StoreConfigView, "cutoffHourUb" | "cutoffMinuteUb">,
) => {
  const parts = DateTime.toParts(DateTime.makeZonedUnsafe(now, { timeZone: UB_ZONE }));
  const left = cutoffHourUb * 60 + cutoffMinuteUb - (parts.hour * 60 + parts.minute);
  const hours = Math.floor(left / 60);

  return {
    label: `TU ${twoDigits(cutoffHourUb)}:${twoDigits(cutoffMinuteUb)}`,
    left: left > 0 ? `${hours > 0 ? `${hours}ц ` : ""}${left % 60}м` : undefined,
  };
};
