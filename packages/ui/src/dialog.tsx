import type { JSX } from "@solidjs/web";
import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { Show } from "solid-js";

import { cx } from "./cx";

export function Modal(props: {
  open: boolean;
  title: string;
  description?: JSX.Element;
  onClose: () => void;
  class?: string;
  children: JSX.Element;
}) {
  return (
    <Dialog open={props.open} onOpenChange={(nextOpen) => (nextOpen ? undefined : props.onClose())}>
      <DialogBackdrop class="fixed inset-0 z-40 bg-black/35" />
      <DialogContent
        class={cx(
          "fixed inset-x-4 top-1/2 z-50 mx-auto max-h-[88dvh] w-auto max-w-[32rem] -translate-y-1/2 overflow-y-auto rounded-[var(--radius-lg)] bg-bg p-5 text-ink shadow-2xl outline-none",
          props.class,
        )}
      >
        <DialogTitle class="pb-3 text-[18px] font-bold tracking-tight">{props.title}</DialogTitle>
        <Show when={props.description}>
          {(description) => (
            <DialogDescription class="-mt-1 pb-4 text-[13.5px] text-ink-2">
              {description()}
            </DialogDescription>
          )}
        </Show>
        {props.children}
      </DialogContent>
    </Dialog>
  );
}

export function Drawer(props: {
  open: boolean;
  title: string;
  prompt?: JSX.Element;
  onClose: () => void;
  side?: "bottom" | "right";
  class?: string;
  children: JSX.Element;
}) {
  const isRight = () => props.side === "right";

  return (
    <Dialog open={props.open} onOpenChange={(nextOpen) => (nextOpen ? undefined : props.onClose())}>
      <DialogBackdrop class="fixed inset-0 z-40 bg-black/35" />
      <DialogContent
        style={isRight() ? { left: "auto", right: "0px", top: "0px", bottom: "0px" } : undefined}
        class={cx(
          "fixed z-50 m-0 flex w-full flex-col overflow-y-auto bg-bg text-ink shadow-2xl outline-none",
          isRight()
            ? "inset-y-0 right-0 left-auto h-dvh max-h-none max-w-[420px] rounded-none px-4"
            : "inset-x-0 max-h-[90dvh] top-auto bottom-0 mx-auto max-w-[44rem] rounded-t-[18px] px-5 pt-0 pb-[calc(env(safe-area-inset-bottom)+20px)] lg:top-1/2 lg:bottom-auto lg:-translate-y-1/2 lg:rounded-[var(--radius-lg)]",
          props.class,
        )}
      >
        <Show when={!isRight()}>
          <div class="mx-auto flex h-6 w-16 items-center justify-center lg:hidden">
            <span class="block h-1 w-10 rounded-full bg-line-2" />
          </div>
        </Show>
        <div
          class={cx(
            "flex items-center justify-between",
            isRight() &&
              "sticky top-0 z-10 -mx-4 mb-4 bg-bg pt-[env(safe-area-inset-top)] pr-1 pl-4 shadow-[0_1px_0_var(--color-line)]",
          )}
        >
          <DialogTitle class="pt-3 pb-3 text-[18px] font-bold tracking-tight">
            {props.title}
          </DialogTitle>
          <Show when={isRight()}>
            <button
              type="button"
              onClick={() => props.onClose()}
              class="min-h-11 px-3 text-[15px] font-medium text-ink-2"
            >
              Хаах
            </button>
          </Show>
        </div>
        <Show when={props.prompt}>
          {(prompt) => (
            <DialogDescription class="-mt-1 pb-4 text-[13.5px] text-ink-2">
              {prompt()}
            </DialogDescription>
          )}
        </Show>
        {props.children}
      </DialogContent>
    </Dialog>
  );
}
