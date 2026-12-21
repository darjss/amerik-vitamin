import type { JSX } from "@solidjs/web";
import { Loading, Show } from "solid-js";
import CaretLeftIcon from "~icons/ph/caret-left-bold";
import MoreIcon from "~icons/ph/dots-three-bold";

import { BottomTabBar } from "./Shell";
import { cx } from "../lib/styles";

export function NavBar(props: {
  back: string;
  backLabel: string;
  title: JSX.Element;
  onMore?: () => void;
}) {
  return (
    <header class="appbar sticky top-0 z-30 -mx-3 mb-2 grid grid-cols-[1fr_auto_1fr] items-center px-2 pt-[calc(env(safe-area-inset-top)+8px)] pb-2 lg:mx-0 lg:bg-transparent lg:px-0 lg:backdrop-blur-none">
      <a
        href={props.back}
        class="inline-flex h-11 items-center gap-1 justify-self-start px-2 text-[15px] font-semibold text-ink hover:opacity-80"
      >
        <CaretLeftIcon class="size-5" />
        {props.backLabel}
      </a>
      <b class="truncate text-[16px] font-bold">{props.title}</b>
      <Show when={props.onMore}>
        {(onMore) => (
          <button
            type="button"
            aria-label="Бусад үйлдэл"
            onClick={() => onMore()()}
            class="btn btn-ghost btn-icon btn-sm btn-round justify-self-end"
          >
            <MoreIcon class="size-5" />
          </button>
        )}
      </Show>
    </header>
  );
}

export function StickyBar(props: { children: JSX.Element }) {
  return <div class="space-y-2 py-2">{props.children}</div>;
}

export function Tabs(props: { current: string; children: JSX.Element }) {
  return (
    <nav class="stabs" aria-label={props.current}>
      {props.children}
    </nav>
  );
}

const countTones = {
  owe: "text-bad",
  wait: "text-warn",
} as const;

export function Tab(props: {
  href: string;
  current: boolean;
  label: string;
  count?: number;
  tone?: keyof typeof countTones;
}) {
  return (
    <a href={props.href} aria-selected={props.current ? "true" : "false"}>
      {props.label}
      <Loading fallback={null}>
        <Show when={props.count !== undefined && props.count > 0}>
          <span class={cx("n", props.tone && countTones[props.tone])}>{props.count}</span>
        </Show>
      </Loading>
    </a>
  );
}

export function TabBar() {
  return <BottomTabBar />;
}
