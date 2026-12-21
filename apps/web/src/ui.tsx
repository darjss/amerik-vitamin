import { Unauthorized } from "@amerik/contracts";
import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, createUniqueId, For, Show } from "solid-js";
import WarningIcon from "~icons/ph/warning-circle-fill";

import { button, cx } from "./styles";

export type Icon = (props: JSX.SvgSVGAttributes<SVGSVGElement>) => JSX.Element;

export const top = "pt-[calc(env(safe-area-inset-top)+10px)]";

export const muted = "text-ink-3";

export const sub = "text-[13.5px] text-ink-2";

export const section = "mt-5";

export const sectionHead = "flex items-baseline justify-between mb-2.5";

export const appear = "enter";

export const panel = "card overflow-hidden";

export const hairline = "relative [&+&]:border-t [&+&]:border-line";

export const oneLine = "min-w-0 truncate";

export const sheetRow =
  "relative flex w-full min-h-[50px] items-center gap-3 px-4 py-2.5 text-left text-[15px] transition-colors hover:bg-sunk/60 active:bg-sunk disabled:text-ink-3 [&+&]:border-t [&+&]:border-line [&_svg]:size-5 [&_svg]:flex-none";

export const groupHead =
  "flex items-baseline gap-2 mt-5 mb-2 mx-0.5 text-[14.5px] font-bold [&_small]:ml-auto [&_small]:text-[12.5px] [&_small]:font-semibold [&_small]:text-ink-3";

export const field = "input";

export const searchBox = "field";

export function Note(props: { children: JSX.Element; large?: boolean }) {
  return (
    <div class={cx("note", props.large && "px-3.5 py-2.5 text-[14.5px]")}>
      <WarningIcon class="mt-0.5 size-4 flex-none text-hi-text" />
      <span class="min-w-0 flex-1">{props.children}</span>
    </div>
  );
}

const pillToneClasses = {
  owe: "pill-bad",
  ok: "pill-ok",
  wait: "pill-warn",
  accent: "pill-accent",
  neutral: "",
} as const;

export type Tone = keyof typeof pillToneClasses;

export function Pill(props: { tone: Tone; children: JSX.Element }) {
  return <span class={cx("pill", pillToneClasses[props.tone])}>{props.children}</span>;
}

export function Segmented<T extends string>(props: {
  options: ReadonlyArray<readonly [T, string, Icon?]>;
  value: T;
  onChange: (value: T) => void;
}) {
  const name = createUniqueId();

  return (
    <div role="radiogroup" class="seg seg-full">
      <For each={props.options}>
        {([value, label, OptionIcon]) => (
          <label
            aria-selected={props.value === value ? "true" : "false"}
            class={cx(
              "inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[var(--radius)] h-9 px-2 text-[14px] font-semibold transition-colors",
              props.value === value ? "bg-surface text-ink shadow-xs" : "text-ink-2 hover:text-ink",
            )}
          >
            <input
              type="radio"
              name={name}
              value={value}
              checked={props.value === value}
              onChange={() => props.onChange(value)}
              class="sr-only"
            />
            {OptionIcon && <OptionIcon class="size-4 flex-none" />}
            {label}
          </label>
        )}
      </For>
    </div>
  );
}

export function Failed(props: { text: string | undefined }) {
  return (
    <Show when={props.text}>
      {(text) => <p class="pb-2.5 text-center text-[13.5px] font-medium text-bad">{text()}</p>}
    </Show>
  );
}

export function SaveButton(props: {
  failed: string | undefined;
  disabled: boolean;
  onClick: () => void;
  children: JSX.Element;
}) {
  return (
    <>
      <Failed text={props.failed} />
      <button
        type="button"
        disabled={props.disabled}
        onClick={() => props.onClick()}
        class={button({ tone: "primary", wide: true })}
      >
        {props.children}
      </button>
    </>
  );
}

export const createCopied = () => {
  const [copied, setCopied] = createSignal<"copied" | "failed" | undefined>(undefined, {
    equals: false,
  });

  createEffect(copied, (state) => {
    const reset = state === undefined ? undefined : setTimeout(() => setCopied(undefined), 2000);

    return reset === undefined ? undefined : () => clearTimeout(reset);
  });

  const copy = (text: string) =>
    navigator.clipboard.writeText(text).then(
      () => setCopied("copied"),
      () => setCopied("failed"),
    );

  return { copied, copy };
};

export function Problem(props: { error: unknown }) {
  const unauthorized = () => props.error instanceof Unauthorized;

  return (
    <div class="card m-4 grid gap-3.5 p-5">
      <Show when={unauthorized()} fallback={<p>Ачаалж чадсангүй. Дахин оролдоно уу.</p>}>
        <p>Дахин нэвтэрнэ үү.</p>
        <a href="/login" class={button({ tone: "primary" })}>
          Нэвтрэх
        </a>
      </Show>
    </div>
  );
}

export function Sheet(props: {
  open: boolean;
  title: string;
  prompt?: JSX.Element;
  onClose: () => void;
  children: JSX.Element;
}) {
  let dialog: HTMLDialogElement | undefined;

  createEffect(
    () => props.open,
    (open) => (open ? dialog?.showModal() : dialog?.close()),
  );

  return (
    <dialog
      ref={(element) => {
        dialog = element;
      }}
      onClose={() => (props.open ? props.onClose() : undefined)}
      onClick={(event) => (event.target === dialog ? dialog.close() : undefined)}
      class="mx-auto mt-auto mb-0 w-full max-w-[44rem] rounded-t-[18px] border-0 bg-bg px-5 pt-0 pb-[calc(env(safe-area-inset-bottom)+20px)] text-ink shadow-2xl backdrop:bg-black/35 lg:my-auto lg:rounded-[var(--radius-lg)]"
    >
      <button
        type="button"
        aria-label="Хаах"
        onClick={() => dialog?.close()}
        class="mx-auto flex h-6 w-16 items-center justify-center lg:hidden"
      >
        <span class="block h-1 w-10 rounded-full bg-line-2" />
      </button>
      <h2 class="pt-3 pb-3 text-[18px] font-bold tracking-tight">{props.title}</h2>
      <Show when={props.prompt}>
        {(prompt) => <div class="-mt-1 pb-4 text-[13.5px] text-ink-2">{prompt()}</div>}
      </Show>
      {props.children}
    </dialog>
  );
}

export function Dock(props: { children: JSX.Element }) {
  return <div class="dock grid gap-2">{props.children}</div>;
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
