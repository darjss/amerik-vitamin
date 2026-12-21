import { buttonClasses, cx } from "@amerik/ui";
import * as Match from "effect/Match";

export { cx };

export const press = "transition-transform duration-100 active:scale-[0.97]";

export const button = (
  options: {
    tone?: "plain" | "butter" | "primary" | "accent" | "line" | "ghost" | "ok" | "bad";
    size?: "sm" | "lg";
    wide?: boolean;
  } = {},
) => {
  const variant = Match.value(options.tone ?? "plain").pipe(
    Match.when("butter", () => "primary" as const),
    Match.when("primary", () => "primary" as const),
    Match.when("accent", () => "primary" as const),
    Match.when("line", () => "outline" as const),
    Match.when("ghost", () => "ghost" as const),
    Match.when("ok", () => "ok" as const),
    Match.when("bad", () => "danger" as const),
    Match.orElse(() => "secondary" as const),
  );

  return cx(
    options.tone === "accent"
      ? cx(
          "btn btn-accent",
          options.size === "sm" && "btn-sm",
          options.size === "lg" && "btn-lg",
          options.wide && "w-full",
        )
      : buttonClasses({ variant, size: options.size, wide: options.wide }),
  );
};

export const round = (options: { tone?: "plain" | "butter" | "glass" | "ghost" } = {}) => {
  const toneClass = Match.value(options.tone ?? "plain").pipe(
    Match.when("butter", () => "btn-primary"),
    Match.when("glass", () => "bg-surface/90 text-ink border border-line backdrop-blur-md"),
    Match.when("ghost", () => "btn-ghost"),
    Match.orElse(() => "btn-quiet"),
  );

  return cx("btn btn-icon btn-round btn-sm", toneClass);
};
