import type { JSX } from "@solidjs/web";

const PADDING = {
  none: "",
  snug: "px-4 py-3",
  normal: "p-5",
  roomy: "px-6 py-12 text-center",
} as const;

export function Patch(props: {
  pad?: keyof typeof PADDING;
  rows?: boolean;
  class?: string;
  children: JSX.Element;
}) {
  return (
    <section
      class={[
        "stitched relative rounded-cloth bg-surface shadow-lift outline-accent/30",
        PADDING[props.pad ?? "normal"],
        props.rows ? "divide-y-2 divide-dashed divide-line" : "",
        props.class,
      ]}
    >
      {props.children}
    </section>
  );
}

export function Notice(props: { alert?: boolean; children: JSX.Element }) {
  return (
    <div
      role={props.alert ? "alert" : undefined}
      class="space-y-2 rounded-cloth bg-butter-soft p-3 text-base"
    >
      {props.children}
    </div>
  );
}
