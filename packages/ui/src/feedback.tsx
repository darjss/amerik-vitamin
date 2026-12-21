import type { JSX } from "@solidjs/web";
import { Progress, ProgressIndicator, ProgressTrack } from "@ui-sdk/solid/progress";
import { Show } from "solid-js";

import { buttonClasses } from "./button";
import { cx } from "./cx";

export function Problem(props: {
  unauthorized?: boolean;
  loginHref?: string;
  fallbackText?: string;
  unauthorizedText?: string;
  loginLabel?: string;
}) {
  return (
    <div class="card m-4 grid gap-3.5 p-5">
      <Show
        when={props.unauthorized}
        fallback={<p>{props.fallbackText ?? "Ачаалж чадсангүй. Дахин оролдоно уу."}</p>}
      >
        <p>{props.unauthorizedText ?? "Дахин нэвтэрнэ үү."}</p>
        <a href={props.loginHref ?? "/login"} class={buttonClasses({ variant: "primary" })}>
          {props.loginLabel ?? "Нэвтрэх"}
        </a>
      </Show>
    </div>
  );
}

export function EmptyState(props: { title: string; note?: string; children?: JSX.Element }) {
  return (
    <div class="flex flex-col items-center gap-1.5 px-6 py-10 text-center">
      <p class="font-semibold text-ink">{props.title}</p>
      <Show when={props.note}>
        <p class="max-w-xs text-[14px] text-ink-2">{props.note}</p>
      </Show>
      {props.children}
    </div>
  );
}

export function Skeleton(props: { class?: string }) {
  return <div class={cx("skeleton", props.class)} aria-hidden="true" />;
}

export function ProgressBar(props: {
  value: number;
  max?: number;
  "aria-label"?: string;
  class?: string;
}) {
  const max = () => props.max ?? 100;
  const full = () => max() > 0 && props.value >= max();

  return (
    <Progress
      value={props.value}
      max={max()}
      aria-label={props["aria-label"] ?? "Явц"}
      class={cx("meter", props.class)}
      data-full={full() ? "" : undefined}
    >
      <ProgressTrack class="h-full w-full">
        <ProgressIndicator
          class="block h-full origin-left transition-transform duration-300"
          style={{
            transform: `scaleX(${max() > 0 ? Math.min(1, Math.max(0, props.value / max())) : 0})`,
          }}
        />
      </ProgressTrack>
    </Progress>
  );
}
