import type { JSX } from "@solidjs/web";
import { Switch as SdkSwitch, SwitchThumb } from "@ui-sdk/solid/switch";
import { Toggle as SdkToggle } from "@ui-sdk/solid/toggle";

import { cx } from "./cx";

export function Toggle(props: {
  pressed: boolean;
  onChange: (pressed: boolean) => void;
  disabled?: boolean;
  "aria-label"?: string;
  class?: string;
  children?: JSX.Element;
}) {
  return (
    <SdkToggle
      pressed={props.pressed}
      onPressedChange={props.onChange}
      disabled={props.disabled}
      aria-label={props["aria-label"]}
      class={props.class}
    >
      {props.children}
    </SdkToggle>
  );
}

export function Switch(props: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  "aria-label"?: string;
  class?: string;
}) {
  return (
    <SdkSwitch
      checked={props.checked}
      onCheckedChange={props.onChange}
      disabled={props.disabled}
      aria-label={props["aria-label"]}
      class={cx(
        "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border border-line-2 bg-sunk transition-colors data-checked:border-primary data-checked:bg-primary data-disabled:opacity-50",
        props.class,
      )}
    >
      <SwitchThumb class="pointer-events-none block size-4.5 translate-x-0.5 rounded-full bg-surface shadow transition-transform data-checked:translate-x-[22px]" />
    </SdkSwitch>
  );
}
