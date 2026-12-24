import type { JSX } from "@solidjs/web";
import { onSettled } from "solid-js";

import { IconButton } from "./Button";
import styles from "./search.module.css";

const PADDING = 8;

const NARROWEST = 440;

const fit = (dialog: HTMLDialogElement) => {
  const field = document.querySelector("header form")?.getBoundingClientRect();
  const seen = window.visualViewport;
  const wide = Math.max(field?.width ?? 0, NARROWEST) + PADDING * 2;

  const sizes = {
    "--x": (field?.right ?? 0) + PADDING - wide,
    "--y": (field?.top ?? 0) - PADDING,
    "--w": wide,
    "--top": seen?.offsetTop ?? 0,
    "--tall": seen?.height ?? window.innerHeight,
  };

  Object.entries(sizes).forEach(([name, size]) => dialog.style.setProperty(name, `${size}px`));
};

export function SearchSheet(props: {
  ref: (dialog: HTMLDialogElement) => void;
  field: JSX.Element;
  aside: JSX.Element;
  onShown: () => void;
  onClose: () => void;
  children: JSX.Element;
}) {
  let dialog!: HTMLDialogElement;

  onSettled(() => {
    const refit = () => fit(dialog);

    refit();
    dialog.showModal();
    props.onShown();
    window.visualViewport?.addEventListener("resize", refit);
    window.visualViewport?.addEventListener("scroll", refit);

    return () => {
      window.visualViewport?.removeEventListener("resize", refit);
      window.visualViewport?.removeEventListener("scroll", refit);
    };
  });

  return (
    <dialog
      ref={(element) => {
        dialog = element;
        props.ref(element);
      }}
      class={["weave", styles.sheet]}
      aria-label="Хайлт"
      onClose={() => props.onClose()}
      onClick={(event) => (event.target === dialog ? dialog.close() : undefined)}
    >
      <div class="flex items-center gap-1 p-2">
        <IconButton class="md:hidden" aria-label="Буцах" onClick={() => dialog.close()}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m15 4-8 8 8 8" />
          </svg>
        </IconButton>
        <div class="min-w-0 flex-1">{props.field}</div>
        {props.aside}
      </div>
      {props.children}
    </dialog>
  );
}
