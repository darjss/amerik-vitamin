import type { JSX } from "@solidjs/web";
import { omit } from "solid-js";

import { FACEBOOK_PAGE_URL } from "../lib/seo";

const TONES = {
  cloth:
    "weave stitched flex min-h-14 bg-orange px-5 py-2 text-md text-ink shadow-press outline-accent active:translate-y-1 active:shadow-pressed",
  ink: "inline-flex min-h-12 bg-ink px-5 text-base text-surface shadow-lift active:translate-y-0.5",
  butter: "inline-flex min-h-12 min-w-24 bg-butter px-4 text-base text-ink active:translate-y-0.5",
  sky: "inline-flex min-h-12 min-w-24 bg-sky px-4 text-base text-ink active:translate-y-0.5",
} as const;

const PRESSABLE =
  "relative items-center justify-center gap-2 rounded-cloth text-center font-bold tracking-tight transition duration-150 ease-out focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-ink disabled:opacity-60";

type Tone = keyof typeof TONES;

export function Button(
  props: JSX.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone; class?: string },
) {
  const rest = omit(props, "tone", "class", "children");

  return (
    <button type="button" {...rest} class={[PRESSABLE, TONES[props.tone ?? "cloth"], props.class]}>
      {props.children}
    </button>
  );
}

export function ButtonLink(
  props: JSX.AnchorHTMLAttributes<HTMLAnchorElement> & {
    tone?: Tone;
    fit?: boolean;
    class?: string;
  },
) {
  const rest = omit(props, "tone", "fit", "class", "children");

  return (
    <a
      {...rest}
      class={[
        PRESSABLE,
        TONES[props.tone ?? "cloth"],
        props.fit ? "mx-auto mt-7 w-fit" : "",
        props.class,
      ]}
    >
      {props.children}
    </a>
  );
}

export function IconButton(
  props: JSX.ButtonHTMLAttributes<HTMLButtonElement> & { class?: string },
) {
  const rest = omit(props, "class", "children");

  return (
    <button
      type="button"
      {...rest}
      class={["icon-line relative grid size-11 flex-none place-items-center", props.class]}
    >
      {props.children}
    </button>
  );
}

export function CloseButton(props: { onClose: () => void }) {
  return (
    <button
      type="button"
      aria-label="Хаах"
      class="size-11 flex-none rounded-full bg-surface text-2xl leading-none shadow-lift transition-transform ease-spring hover:rotate-90"
      onClick={() => props.onClose()}
    >
      ×
    </button>
  );
}

const LINK_LINE =
  "font-bold text-accent underline decoration-dashed decoration-2 underline-offset-4 hover:decoration-wavy hover:decoration-thread";

export function TextLink(props: JSX.AnchorHTMLAttributes<HTMLAnchorElement> & { class?: string }) {
  const rest = omit(props, "class", "children");

  return (
    <a {...rest} class={[LINK_LINE, props.class]}>
      {props.children}
    </a>
  );
}

export function FacebookLink(props: { children: JSX.Element }) {
  return (
    <TextLink href={FACEBOOK_PAGE_URL} target="_blank" rel="noopener noreferrer">
      {props.children}
    </TextLink>
  );
}

export function TextButton(props: { class?: string; onClick: () => void; children: JSX.Element }) {
  return (
    <button type="button" class={[LINK_LINE, props.class]} onClick={() => props.onClick()}>
      {props.children}
    </button>
  );
}
