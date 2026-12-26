import { Button, buttonClasses, cx, EmptyState } from "@amerik/ui";
import { Failure } from "@amerik/sdk";
import { useLocation } from "@solidjs/router";
import type { ComponentProps, JSX } from "@solidjs/web";
import {
  createEffect,
  createSignal,
  createUniqueId,
  Errored,
  For,
  Loading,
  Match,
  Show,
  Switch,
} from "solid-js";
import type { Accessor } from "solid-js";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import WarningIcon from "~icons/ph/warning-circle-fill";

import { ListSkeleton } from "./Skeletons";

export { Badge as Pill, Drawer } from "@amerik/ui";

export type Icon = (props: JSX.SvgSVGAttributes<SVGSVGElement>) => JSX.Element;

const artPlaces = { sun: 0, box: 1, tote: 2, orange: 3, plane: 4 } as const;

export type ArtName = keyof typeof artPlaces;

export function Art(props: { name: ArtName }) {
  return <i class="art" aria-hidden="true" style={{ "--art": String(artPlaces[props.name]) }} />;
}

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

export function Tag(props: { icon: Icon; label?: string; children: JSX.Element }) {
  return (
    <span class="tag num flex-none" title={props.label}>
      {props.icon({ class: "size-4 flex-none text-ink-3", "aria-hidden": "true" })}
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
          <label aria-selected={props.value === value ? "true" : "false"}>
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
            target={props.retry && "_blank"}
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

export function Loaded(props: { skeleton?: JSX.Element; class?: string; children: JSX.Element }) {
  return (
    <Errored fallback={(error) => <Problem error={error()} />}>
      <Loading fallback={props.skeleton ?? <ListSkeleton />}>
        <div class={cx("enter", props.class)}>{props.children}</div>
      </Loading>
    </Errored>
  );
}

export function EmptyCard(props: ComponentProps<typeof EmptyState>) {
  return (
    <div class="card">
      <EmptyState {...props} />
    </div>
  );
}

type RowsProps<T> = {
  items: ReadonlyArray<T>;
  keyOf: (item: T) => string;
  children: (item: Accessor<T>) => JSX.Element;
};

export function Rows<T>(props: RowsProps<T>) {
  return (
    <div class="card divide overflow-hidden">
      <For each={props.items} keyed={props.keyOf}>
        {props.children}
      </For>
    </div>
  );
}

export function RowsOrEmpty<T>(props: RowsProps<T> & { empty: string }) {
  return (
    <Show when={props.items.length > 0} fallback={<EmptyCard title={props.empty} />}>
      <Rows {...props} />
    </Show>
  );
}

export function Section(props: { title: string; note?: JSX.Element; children: JSX.Element }) {
  return (
    <section>
      <h2 class="label mb-1.5 flex items-baseline px-1">
        <span>{props.title}</span>
        <span class="num ml-auto">{props.note}</span>
      </h2>
      {props.children}
    </section>
  );
}

export function Meter(props: { done: number; total: number; class?: string }) {
  const ratio = () => (props.total > 0 ? Math.min(1, props.done / props.total) : 0);

  return (
    <div class={cx("meter", props.class)}>
      <i style={{ transform: `scaleX(${ratio()})` }} />
    </div>
  );
}

export function Field(props: {
  label: string;
  value: string;
  onInput: (value: string) => void;
  num?: boolean;
  numeric?: boolean;
  list?: ReadonlyArray<string>;
}) {
  const listId = createUniqueId();

  return (
    <label class="grid gap-1">
      <span class="label">{props.label}</span>
      <input
        class={cx("input", (props.num || props.numeric) && "num")}
        inputmode={props.numeric ? "numeric" : undefined}
        list={props.list && listId}
        value={props.value}
        onInput={(event) => props.onInput(event.currentTarget.value)}
      />
      <Show when={props.list}>
        {(options) => (
          <datalist id={listId}>
            <For each={options()}>{(option) => <option value={option} />}</For>
          </datalist>
        )}
      </Show>
    </label>
  );
}

export function Dock(props: { children: JSX.Element }) {
  return <div class="dock grid gap-2">{props.children}</div>;
}
