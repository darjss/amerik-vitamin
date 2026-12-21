import type { JSX } from "@solidjs/web";
import { Button as SdkButton } from "@ui-sdk/solid/button";
import * as Match from "effect/Match";

import { cx } from "./cx";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "outline" | "ok";

export type ButtonSize = "sm" | "md" | "lg";

const variantClasses = (variant: ButtonVariant) =>
  Match.value(variant).pipe(
    Match.when("primary", () => "btn-primary"),
    Match.when("secondary", () => "btn-quiet"),
    Match.when("ghost", () => "btn-ghost"),
    Match.when("danger", () => "btn-bad"),
    Match.when("outline", () => "btn-line"),
    Match.when("ok", () => "btn-ok"),
    Match.exhaustive,
  );

const sizeClasses = (size: ButtonSize) =>
  Match.value(size).pipe(
    Match.when("sm", () => "btn-sm"),
    Match.when("md", () => ""),
    Match.when("lg", () => "btn-lg"),
    Match.exhaustive,
  );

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
    variantClasses(options.variant ?? "secondary"),
    sizeClasses(options.size ?? "md"),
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
