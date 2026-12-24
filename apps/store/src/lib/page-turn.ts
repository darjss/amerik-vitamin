import type { RouterHistory } from "@solidjs/router";
import { browserHistory, useBeforeLeave } from "@solidjs/router";
import { createSignal, onSettled } from "solid-js";

const READY_WITHIN_MS = 100;

const FRAME_PAGE = /^\/($|[?]|[cbp]\/)/u;

type Turn = {
  readonly to: string;
  readonly back: boolean;
  readonly go: () => void;
};

type SlowTurn = { readonly to: string; readonly room: number };

let showSlow: ((turn: SlowTurn) => void) | undefined;

let current: Turn | undefined;

let tapped: HTMLAnchorElement | undefined;

const pathOf = (place: { pathname: string; search: string }) => place.pathname + place.search;

let shown = import.meta.env.SSR ? "" : pathOf(window.location);

const rooms = new Map<string, number>();

const within = (work: Promise<boolean>, ms: number) =>
  Promise.race([work, new Promise<boolean>((resolve) => setTimeout(resolve, ms, false))]);

const pageReady = (turn: Turn) =>
  within(
    FRAME_PAGE.test(turn.to)
      ? import("../frames/reads").then(
          (reads) => reads.landPage(turn.to, turn.back),
          () => false,
        )
      : Promise.resolve(true),
    READY_WITHIN_MS,
  );

const start = async (turn: Turn) => {
  current = turn;
  rooms.set(shown, document.documentElement.scrollHeight);

  const ready = await pageReady(turn);

  const go = () => {
    const _slow = ready ? undefined : showSlow?.({ to: turn.to, room: rooms.get(turn.to) ?? 0 });

    current = undefined;
    shown = turn.to;
    turn.go();
  };

  return current === turn ? go() : undefined;
};

const listenForTaps = () => {
  useBeforeLeave((event) => {
    const url = tapped ? new URL(tapped.href) : undefined;

    tapped = undefined;

    const _started =
      url && event.to === pathOf(url) + url.hash && pathOf(url) !== shown
        ? (event.preventDefault(),
          current?.to === pathOf(url)
            ? undefined
            : void start({ to: pathOf(url), back: false, go: () => event.retry(true) }))
        : (current = undefined);
  });
};

export const usePageTurns = () => {
  const [slowTurn, setSlowTurn] = createSignal<SlowTurn>();

  onSettled(() => {
    showSlow = setSlowTurn;
  });

  const _listening = import.meta.env.SSR ? undefined : listenForTaps();

  return slowTurn;
};

const noteTap = (event: MouseEvent) => {
  tapped = event.target instanceof Element ? (event.target.closest("a") ?? undefined) : undefined;
};

const pageHistory = (): RouterHistory => {
  const history = browserHistory();

  document.addEventListener("click", noteTap, true);

  return {
    ...history,
    set: (next) => {
      history.set(next);
      shown = pathOf(window.location);
    },
    init: (notify) =>
      history.init?.(
        (value) => void start({ to: pathOf(window.location), back: true, go: () => notify(value) }),
      ) ?? (() => undefined),
  };
};

export const clientHistory = import.meta.env.SSR ? undefined : pageHistory();
