import type { JSX } from "@solidjs/web";
import { createEffect, Show } from "solid-js";

import { CloseButton } from "./Button";
import { Heading } from "./Text";

const FRAME = "bg-canvas text-ink overscroll-contain backdrop:bg-ink/60";

const SIDES = {
  left: "fixed inset-y-0 right-auto left-0 m-0 h-dvh max-h-none w-[min(88vw,400px)] flex-col shadow-sheet open:flex open:animate-slide-left",
  right:
    "fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-[min(94vw,440px)] flex-col shadow-sheet open:flex open:animate-slide-right",
  middle:
    "m-auto max-h-[90dvh] w-[min(94vw,500px)] rounded-cloth px-5 py-6 text-md shadow-sheet open:animate-drop-in",
} as const;

export function Dialog(props: {
  side: keyof typeof SIDES;
  title: string;
  open?: boolean;
  onClose: () => void;
  children: (close: () => void) => JSX.Element;
}) {
  let dialog!: HTMLDialogElement;

  const close = () => dialog.close();

  createEffect(
    () => props.open ?? true,
    (open) => (open && !dialog.open ? dialog.showModal() : open ? undefined : dialog.close()),
  );

  return (
    <dialog
      ref={dialog}
      class={[FRAME, SIDES[props.side]]}
      aria-label={props.title}
      onClose={() => props.onClose()}
      onClick={(event) => (event.target === dialog ? close() : undefined)}
    >
      <Show
        when={props.side === "middle"}
        fallback={
          <div class="gingham flex items-center justify-between py-2.5 pr-2.5 pl-5">
            <Heading class="-rotate-2 bg-surface px-3 pt-0.5 pb-1">{props.title}</Heading>
            <CloseButton onClose={close} />
          </div>
        }
      >
        <div class="mb-3 flex items-start justify-between gap-3">
          <Heading class="pt-1" as="h2">
            {props.title}
          </Heading>
          <CloseButton onClose={close} />
        </div>
      </Show>
      {props.children(close)}
    </dialog>
  );
}
