import { Show } from "solid-js";

import { BRAND_LABELS } from "../lib/navigation";

const CLOTH = [
  "bg-butter-soft text-danger",
  "bg-sky-soft text-accent",
  "bg-peach-soft text-ink-muted",
] as const;

export function BrandPatch(props: {
  href: string;
  name: string;
  index: number;
  current?: boolean;
  note?: string;
  plain?: boolean;
}) {
  return (
    <a
      href={props.href}
      class={[
        "weave stitched flex min-h-15 flex-col items-center justify-center gap-1 rounded-cloth p-2 text-center shadow-lift outline-current/45 transition-transform duration-200 ease-spring odd:-rotate-1 even:rotate-1 hover:scale-103 focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-ink focus-visible:outline-solid active:scale-97 aria-[current=page]:underline",
        props.plain ? "bg-surface text-ink" : CLOTH[props.index % CLOTH.length],
      ]}
      aria-current={props.current ? "page" : undefined}
    >
      <Show
        when={BRAND_LABELS.get(props.href)}
        fallback={
          <b class={["text-base leading-tight font-black tracking-tight", { satin: !props.plain }]}>
            {props.name}
          </b>
        }
      >
        {(label) => (
          <img
            src={label()}
            alt={props.name}
            width="480"
            height="168"
            loading="lazy"
            decoding="async"
            class={[
              "w-full rounded-cloth border bg-surface p-1",
              props.current
                ? "border-ink outline-2 outline-ink"
                : "border-dashed border-ink-muted/60",
            ]}
          />
        )}
      </Show>
      <Show when={props.note}>
        <span class="text-sm text-ink-muted">{props.note}</span>
      </Show>
    </a>
  );
}
