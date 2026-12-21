import type { JSX } from "@solidjs/web";
import {
  Select as SdkSelect,
  SelectContent,
  SelectItem,
  SelectItemText,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { For } from "solid-js";

import { cx } from "./cx";

export type SelectOption<T extends string = string> = {
  readonly value: T;
  readonly label: string;
  readonly disabled?: boolean;
};

export function Select<T extends string = string>(props: {
  options: ReadonlyArray<SelectOption<T>>;
  value: T | null;
  onChange: (value: T | null) => void;
  placeholder?: string;
  "aria-label"?: string;
  class?: string;
  children?: JSX.Element;
}) {
  return (
    <SdkSelect
      value={props.value}
      onValueChange={(next) => props.onChange(next)}
      items={props.options.map((option) => ({ value: option.value, label: option.label }))}
    >
      <SelectTrigger
        aria-label={props["aria-label"]}
        class={cx(
          "input flex items-center justify-between gap-2 text-left text-[14px]",
          props.class,
        )}
      >
        <SelectValue placeholder={props.placeholder} />
      </SelectTrigger>
      <SelectContent class="z-50 max-h-64 min-w-(--anchor-width) overflow-y-auto rounded-[var(--radius)] border border-line bg-surface p-1 text-ink shadow-lg">
        <For each={props.options}>
          {(option) => (
            <SelectItem
              value={option.value}
              disabled={option.disabled}
              class="flex cursor-pointer items-center rounded-[calc(var(--radius)-2px)] px-3 py-2 text-[14px] outline-none data-disabled:opacity-45 data-highlighted:bg-sunk data-selected:font-semibold"
            >
              <SelectItemText>{option.label}</SelectItemText>
            </SelectItem>
          )}
        </For>
      </SelectContent>
    </SdkSelect>
  );
}
