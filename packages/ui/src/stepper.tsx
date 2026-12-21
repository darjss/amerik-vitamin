import type { JSX } from "@solidjs/web";

import { cx } from "./cx";

export function Stepper(props: {
  value: number;
  onDecrement: () => void;
  onIncrement: () => void;
  min?: number;
  size?: "sm" | "lg";
  decrementLabel?: string;
  incrementLabel?: string;
  display?: JSX.Element;
  decrementIcon?: JSX.Element;
  incrementIcon?: JSX.Element;
  class?: string;
}) {
  const isSmall = () => props.size === "sm";
  const disabledMinus = () => props.min !== undefined && props.value <= props.min;

  return (
    <div class={cx(isSmall() ? "stepper stepper-sm" : "flex items-center gap-3", props.class)}>
      <button
        type="button"
        aria-label={props.decrementLabel ?? "Хасах"}
        disabled={disabledMinus()}
        onClick={() => props.onDecrement()}
        class={cx(!isSmall() && "btn btn-quiet btn-icon size-14 rounded-full")}
      >
        {props.decrementIcon ?? "−"}
      </button>
      {props.display ?? <span class="v num">{props.value}</span>}
      <button
        type="button"
        aria-label={props.incrementLabel ?? "Нэмэх"}
        onClick={() => props.onIncrement()}
        class={cx(!isSmall() && "btn btn-quiet btn-icon size-14 rounded-full")}
      >
        {props.incrementIcon ?? "+"}
      </button>
    </div>
  );
}
