import type { JSX } from "@solidjs/web";

import { cx } from "./cx";

const toneClasses = {
  owe: "pill-bad",
  ok: "pill-ok",
  wait: "pill-warn",
  accent: "pill-accent",
  neutral: "pill-plain",
} as const;

export type BadgeTone = keyof typeof toneClasses;

export function Badge(props: { tone: BadgeTone; class?: string; children: JSX.Element }) {
  return <span class={cx("pill", toneClasses[props.tone], props.class)}>{props.children}</span>;
}
