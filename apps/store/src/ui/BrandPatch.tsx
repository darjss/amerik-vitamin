import { Show } from "solid-js";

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
        "weave stitched flex min-h-15 flex-col items-center justify-center rounded-cloth px-2.5 py-2 text-center shadow-lift outline-current/45 transition-transform duration-200 ease-spring odd:-rotate-1 even:rotate-1 hover:scale-103 focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-ink focus-visible:outline-solid active:scale-97 aria-[current=page]:underline",
        props.plain ? "bg-surface text-ink" : CLOTH[props.index % CLOTH.length],
      ]}
      aria-current={props.current ? "page" : undefined}
    >
      <b class={["text-base leading-tight font-black tracking-tight", { satin: !props.plain }]}>
        {props.name}
      </b>
      <Show when={props.note}>
        <span class="text-sm text-ink-muted">{props.note}</span>
      </Show>
    </a>
  );
}
