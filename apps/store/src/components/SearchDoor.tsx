import { useLocation, useNavigate } from "@solidjs/router";
import { createEffect, createSignal, lazy, onSettled, Show, untrack } from "solid-js";

import { warmAfterLoad } from "../lib/after-load";
import { LazyPart } from "./Problem";

const loadOverlay = () => import("./SearchOverlay");

const SearchOverlay = lazy(() => loadOverlay().then((mod) => ({ default: mod.SearchOverlay })));

const DOORS = "[data-search-door], form[role=search]";

const doorAt = (event: Event) =>
  event.target instanceof Element ? event.target.closest<HTMLElement>(DOORS) : null;

const searchIsOpen = () => Boolean(window.history.state?.search);

const keepPageScroll = () => window.dispatchEvent(new Event("scroll"));

export function SearchDoor(props: { ref: (onKnock: (event: Event) => void) => void }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [shown, setShown] = createSignal(false);
  let keyboard!: HTMLInputElement;
  let opener: { readonly door: HTMLElement; readonly path: string } | undefined;

  createEffect(
    () => location.state,
    (state) => {
      setShown(state !== null && state !== undefined && "search" in state);
    },
  );

  createEffect(shown, (isShown) => {
    const _returned =
      !isShown && opener?.path === location.pathname
        ? opener.door.focus({ preventScroll: true })
        : undefined;

    opener = isShown ? opener : undefined;
  });

  const open = (query: string) => {
    document.querySelector<HTMLDialogElement>("dialog[open]")?.close();
    keyboard.value = query;
    keyboard.focus({ preventScroll: true });
    navigate(`${location.pathname}${location.search}`, { state: { search: {} }, scroll: false });
    setShown(true);
    requestAnimationFrame(keepPageScroll);
  };

  const leave = () => {
    const _backed = searchIsOpen() ? window.history.back() : undefined;

    setShown(false);
  };

  const onKnock = (event: Event) => {
    const door = doorAt(event);
    const written = door?.querySelector("input");
    const query = written?.value ?? "";

    const _reset = written ? (written.value = String(location.query.q ?? "")) : undefined;

    const returnTo = navigator.maxTouchPoints > 0 && written ? undefined : (written ?? door);

    opener = door && returnTo ? { door: returnTo, path: location.pathname } : undefined;

    return door ? (event.preventDefault(), open(query)) : undefined;
  };

  untrack(() => props.ref(onKnock));

  onSettled(() => {
    warmAfterLoad(loadOverlay);

    const onIntent = (event: Event) => (doorAt(event) ? void loadOverlay() : undefined);

    const onClick = (event: Event) => (event.defaultPrevented ? undefined : onKnock(event));

    document.addEventListener("pointerdown", onIntent);
    document.addEventListener("click", onClick);
    document.addEventListener("input", onKnock);

    return () => {
      document.removeEventListener("pointerdown", onIntent);
      document.removeEventListener("click", onClick);
      document.removeEventListener("input", onKnock);
    };
  });

  return (
    <>
      <div class="fixed top-0">
        <input
          ref={keyboard}
          type="search"
          class="sr-only text-md"
          tabindex={-1}
          aria-hidden="true"
        />
      </div>
      <Show when={shown()}>
        <LazyPart onClose={leave}>
          <SearchOverlay keyboard={keyboard} onClose={leave} />
        </LazyPart>
      </Show>
    </>
  );
}
