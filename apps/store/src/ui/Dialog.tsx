import type { JSX } from "@solidjs/web";
import { createEffect } from "solid-js";

import { CloseButton } from "./Button";
import { Heading } from "./Text";

const FRAME = "text-ink overscroll-contain backdrop:bg-ink/60";

const SIDES = {
  left: "fixed inset-y-0 right-auto left-0 m-0 h-dvh max-h-none w-[min(88vw,400px)] flex-col bg-canvas shadow-sheet open:flex open:animate-slide-left",
  bag: "weave fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-[min(94vw,440px)] flex-col overflow-hidden bg-peach-soft shadow-sheet open:flex open:animate-slide-right",
  middle:
    "m-auto max-h-[90dvh] w-[min(94vw,500px)] rounded-cloth bg-canvas px-5 py-6 text-md shadow-sheet open:animate-drop-in",
} as const;

const HEADERS = {
  left: "gingham items-center py-2.5 pr-2.5 pl-5",
  bag: "pointer-events-none absolute inset-x-0 top-0 z-5 items-start p-2.5 *:pointer-events-auto",
  middle: "mb-3 items-start gap-3",
} as const;

const TITLES = {
  left: "-rotate-2 bg-surface px-3 pt-0.5 pb-1",
  bag: "-rotate-2 bg-surface px-3 pt-0.5 pb-1 shadow-lift",
  middle: "pt-1",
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
      <div class={["flex justify-between", HEADERS[props.side]]}>
        <Heading class={TITLES[props.side]}>{props.title}</Heading>
        <CloseButton onClose={close} />
      </div>
      {props.children(close)}
    </dialog>
  );
}
