import type { JSX } from "@solidjs/web";
import { omit, Show } from "solid-js";

import { localPhone } from "../lib/store-format";

const CONTROL =
  "block min-h-14 w-full rounded-cloth border-2 border-line-strong bg-surface px-4 py-3 text-lg font-semibold outline-0 placeholder:font-medium placeholder:text-ink-muted/80 focus:border-thread focus:ring-4 focus:ring-butter/50 aria-invalid:border-danger";

export function Field(props: {
  label: JSX.Element;
  control?: string;
  labelAnchor?: string;
  optional?: boolean;
  hint?: JSX.Element;
  error?: string;
  children: JSX.Element;
}) {
  return (
    <div>
      <Show
        when={props.control}
        fallback={
          <span id={props.labelAnchor} class="mb-2 block text-md font-bold tracking-tight">
            {props.label}
          </span>
        }
      >
        {(control) => (
          <label for={control()} class="mb-2 block text-md font-bold tracking-tight">
            {props.label}
            <Show when={props.optional}>
              <small class="ml-1 text-sm font-medium text-ink-muted">(заавал биш)</small>
            </Show>
          </label>
        )}
      </Show>
      {props.children}
      <Show when={props.error}>
        {(message) => (
          <p
            id={props.control ? `${props.control}-error` : undefined}
            role="alert"
            class="mt-2 text-sm font-semibold text-danger"
          >
            {message()}
          </p>
        )}
      </Show>
      <Show when={props.hint}>
        <p class="mt-2 text-sm text-ink-muted">{props.hint}</p>
      </Show>
    </div>
  );
}

export function Input(
  props: JSX.InputHTMLAttributes<HTMLInputElement> & { big?: boolean; class?: string },
) {
  const rest = omit(props, "big", "class");

  return (
    <input
      {...rest}
      class={[CONTROL, props.big ? "text-2xl font-bold tracking-widest" : "", props.class]}
    />
  );
}

export function PhoneInput(
  props: Omit<JSX.InputHTMLAttributes<HTMLInputElement>, "onInput"> & {
    big?: boolean;
    class?: string;
    onPhone: (phone: string) => void;
  },
) {
  const rest = omit(props, "onPhone");

  const read = (field: HTMLInputElement) => {
    const phone = localPhone(field.value);
    const _tidied = field.value === phone ? undefined : (field.value = phone);

    props.onPhone(phone);
  };

  return (
    <Input
      type="tel"
      inputmode="numeric"
      autocomplete="tel-national"
      placeholder="99112233"
      {...rest}
      onInput={(event) => read(event.currentTarget)}
    />
  );
}

export function TextArea(props: JSX.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} class={[CONTROL, "resize-y font-medium"]} />;
}

export function Select(props: JSX.SelectHTMLAttributes<HTMLSelectElement>) {
  const rest = omit(props, "children");

  return (
    <select {...rest} class={CONTROL}>
      {props.children}
    </select>
  );
}

const CHIP =
  "stitched rounded-cloth bg-surface px-3.5 text-base font-semibold outline-ink/25 transition-transform duration-200 ease-spring active:scale-95";

const CHIP_ON =
  "aria-checked:-rotate-1 aria-checked:bg-butter aria-checked:outline-thread aria-[current=page]:bg-butter aria-[current=page]:outline-thread";

const CHIP_KINDS = {
  chip: "min-h-12",
  half: "min-h-15 text-left leading-tight",
  stack: "min-h-15 py-2.5 leading-tight",
  photo: "size-18 shrink-0 p-2",
} as const;

export function Chip(props: {
  anchor?: string;
  kind?: keyof typeof CHIP_KINDS;
  label?: string;
  checked: boolean;
  disabled?: boolean;
  onSelect: () => void;
  children: JSX.Element;
}) {
  return (
    <button
      id={props.anchor}
      type="button"
      role="radio"
      class={[CHIP, CHIP_ON, CHIP_KINDS[props.kind ?? "chip"], "disabled:opacity-40"]}
      aria-label={props.label}
      aria-checked={props.checked ? "true" : "false"}
      disabled={props.disabled}
      onClick={() => props.onSelect()}
    >
      {props.children}
    </button>
  );
}

export function ChipLink(props: { href: string; current: boolean; children: JSX.Element }) {
  return (
    <a
      href={props.href}
      class={[CHIP, CHIP_ON, "flex min-h-11 flex-none items-center whitespace-nowrap"]}
      aria-current={props.current ? "page" : undefined}
    >
      {props.children}
    </a>
  );
}

const SCRAPS = ["bg-butter-soft", "bg-sky-soft", "bg-peach-soft"] as const;

export const scrap = (index: number) => SCRAPS[index % SCRAPS.length];

const CHOICE =
  "weave stitched mt-2.5 flex min-h-15 w-full items-center gap-3.5 rounded-cloth px-4.5 py-2 text-left text-md font-bold outline-ink/25 transition-transform duration-200 ease-spring hover:-rotate-1 hover:scale-101";

export function Choice(props: { index: number; onSelect: () => void; children: JSX.Element }) {
  return (
    <button type="button" class={[CHOICE, scrap(props.index)]} onClick={() => props.onSelect()}>
      {props.children}
    </button>
  );
}

export function ChoiceLink(props: { index: number; href: string; children: JSX.Element }) {
  return (
    <a href={props.href} class={[CHOICE, scrap(props.index)]}>
      {props.children}
    </a>
  );
}
