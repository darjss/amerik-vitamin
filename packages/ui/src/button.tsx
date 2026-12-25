import type { JSX } from "@solidjs/web";
import { Button as SdkButton } from "@ui-sdk/solid/button";

import { cx } from "./cx";

const variantClassMap = {
  primary: "btn-primary",
  secondary: "btn-quiet",
  ghost: "btn-ghost",
  danger: "btn-bad",
  outline: "btn-line",
  ok: "btn-ok",
} as const;

const sizeClassMap = {
  sm: "btn-sm",
  md: "",
  lg: "btn-lg",
} as const;

type ButtonOptions = {
  variant?: keyof typeof variantClassMap;
  size?: keyof typeof sizeClassMap;
  wide?: boolean;
};

export const buttonClasses = (options: ButtonOptions = {}) =>
  cx(
    "btn",
    variantClassMap[options.variant ?? "secondary"],
    sizeClassMap[options.size ?? "md"],
    options.wide && "w-full",
  );

export function Button(
  props: ButtonOptions & {
    disabled?: boolean;
    onClick?: () => void | Promise<void>;
    children?: JSX.Element;
  },
) {
  return (
    <SdkButton
      disabled={props.disabled}
      onClick={() => props.onClick?.()}
      class={buttonClasses({ variant: props.variant, size: props.size, wide: props.wide })}
    >
      {props.children}
    </SdkButton>
  );
}
