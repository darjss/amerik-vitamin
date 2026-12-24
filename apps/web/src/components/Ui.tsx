import { Badge, Button, buttonClasses, cx, Drawer, EmptyState } from "@amerik/ui";
import type { BadgeTone } from "@amerik/ui";
import { Failure } from "@amerik/sdk";
import { useLocation } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, createUniqueId, For, Match, Show, Switch } from "solid-js";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import WarningIcon from "~icons/ph/warning-circle-fill";

export type Icon = (props: JSX.SvgSVGAttributes<SVGSVGElement>) => JSX.Element;

export type Tone = BadgeTone;

export { Drawer, EmptyState };

export const sheetRow =
  "relative flex w-full min-h-[50px] items-center gap-3 px-4 py-2.5 text-left text-[15px] transition-colors hover:bg-sunk/60 active:bg-sunk disabled:text-ink-3 [&+&]:border-t [&+&]:border-line [&_svg]:size-5 [&_svg]:flex-none";

export function Note(props: { children: JSX.Element; large?: boolean }) {
  return (
    <div class={cx("note", props.large && "px-3.5 py-2.5 text-[14.5px]")}>
      <WarningIcon class="mt-0.5 size-4 flex-none text-hi-text" />
      <span class="min-w-0 flex-1">{props.children}</span>
    </div>
  );
}

export function Pill(props: { tone: Tone; children: JSX.Element }) {
  return <Badge tone={props.tone}>{props.children}</Badge>;
}

export function Tag(props: { icon: Icon; label?: string; children: JSX.Element }) {
  return (
    <span class="pill num flex-none" title={props.label}>
      {props.icon({ class: "size-3.5 flex-none text-ink-3", "aria-hidden": "true" })}
      <Show when={props.label}>{(label) => <span class="sr-only">{label()}</span>}</Show>
      {props.children}
    </span>
  );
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

export function Failed(props: { failure: Failure | undefined; start?: boolean }) {
  return (
    <Show when={props.failure}>
      {(failure) => (
        <p
          role="alert"
          class={cx(
            "text-[13.5px] font-medium text-bad",
            props.start ? "mt-1.5" : "pb-2.5 text-center",
          )}
        >
          {failure().text}
          <Show when={failure().action === "login"}>
            {" "}
            <a href="/login" target="_blank" class="font-semibold underline underline-offset-2">
              Нэвтрэх
            </a>
          </Show>
        </p>
      )}
    </Show>
  );
}

export function SaveButton(props: {
  failed: Failure | undefined;
  disabled: boolean;
  onClick: () => void;
  children: JSX.Element;
}) {
  return (
    <>
      <Failed failure={props.failed} />
      <Button variant="primary" wide disabled={props.disabled} onClick={() => props.onClick()}>
        {props.children}
      </Button>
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

const LOAD_FAILURE: Failure = {
  text: "Ачаалж чадсангүй. Дахин оролдоно уу.",
  action: "retry",
};

const failureOfPage = Option.liftPredicate(Schema.is(Schema.Struct({ failure: Failure })));

const reloadPage = () => window.location.reload();

export function Problem(props: { error: unknown; retry?: () => void }) {
  const location = useLocation();
  const [offline, setOffline] = createSignal(false);

  const failure = () =>
    Option.match(failureOfPage(props.error), {
      onNone: () => LOAD_FAILURE,
      onSome: (thrown) => thrown.failure,
    });

  const retry = () => {
    setOffline(!navigator.onLine);
    const _reload = navigator.onLine ? (props.retry ?? reloadPage)() : undefined;
  };

  return (
    <div role="alert" class="card m-4 grid gap-3.5 p-5">
      <p>{offline() ? "Интернэт алга. Холболтоо шалгаад дахин оролдоно уу." : failure().text}</p>
      <Switch>
        <Match when={failure().action === "login"}>
          <a
            href={`/login?next=${encodeURIComponent(location.pathname + location.search)}`}
            class={buttonClasses({ variant: "primary" })}
          >
            Нэвтрэх
          </a>
        </Match>
        <Match when={failure().action === "back"}>
          <a href="/" class={buttonClasses({})}>
            Нүүр рүү буцах
          </a>
        </Match>
        <Match when={failure().action === "retry"}>
          <Button variant="primary" onClick={retry}>
            Дахин оролдох
          </Button>
        </Match>
      </Switch>
    </div>
  );
}

export function Dock(props: { children: JSX.Element }) {
  return <div class="dock grid gap-2">{props.children}</div>;
}
