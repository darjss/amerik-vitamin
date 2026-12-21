import * as Match from "effect/Match";

export const cx = (...parts: ReadonlyArray<string | false | null | undefined>) =>
  parts.filter(Boolean).join(" ");

export const press = "transition-transform duration-100 active:scale-[0.97]";

export const button = (
  options: {
    tone?: "plain" | "butter" | "primary" | "accent" | "line" | "ghost" | "ok" | "bad";
    size?: "sm" | "lg";
    wide?: boolean;
  } = {},
) => {
  const toneClass = Match.value(options.tone ?? "plain").pipe(
    Match.when("butter", () => "btn-primary"),
    Match.when("primary", () => "btn-primary"),
    Match.when("accent", () => "btn-accent"),
    Match.when("line", () => "btn-line"),
    Match.when("ghost", () => "btn-ghost"),
    Match.when("ok", () => "btn-ok"),
    Match.when("bad", () => "btn-bad"),
    Match.orElse(() => "btn-quiet"),
  );

  const sizeClass = Match.value(options.size).pipe(
    Match.when("sm", () => "btn-sm"),
    Match.when("lg", () => "btn-lg"),
    Match.orElse(() => ""),
  );

  return cx("btn", toneClass, sizeClass, options.wide && "w-full");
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
