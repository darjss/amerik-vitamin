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

export type ButtonVariant = keyof typeof variantClassMap;

export type ButtonSize = keyof typeof sizeClassMap;

export const buttonClasses = (
  options: {
    variant?: ButtonVariant;
    size?: ButtonSize;
    wide?: boolean;
    icon?: boolean;
    round?: boolean;
  } = {},
) =>
  cx(
    "btn",
    variantClassMap[options.variant ?? "secondary"],
    sizeClassMap[options.size ?? "md"],
    options.wide && "w-full",
    options.icon && "btn-icon",
    options.round && "btn-round",
  );

export function Button(props: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  wide?: boolean;
  icon?: boolean;
  round?: boolean;
  disabled?: boolean;
  class?: string;
  "aria-label"?: string;
  onClick?: () => void | Promise<void>;
  children?: JSX.Element;
}) {
  return (
    <SdkButton
      disabled={props.disabled}
      aria-label={props["aria-label"]}
      onClick={() => props.onClick?.()}
      class={cx(
        buttonClasses({
          variant: props.variant,
          size: props.size,
          wide: props.wide,
          icon: props.icon,
          round: props.round,
        }),
        props.class,
      )}
    >
      {props.children}
    </SdkButton>
  );
}
