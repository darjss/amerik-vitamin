import type { RouterHistory } from "@solidjs/router";
import { browserHistory, useBeforeLeave } from "@solidjs/router";
import { createSignal, onSettled, runWithOwner } from "solid-js";

const READY_WITHIN_MS = 100;

const FRAME_PAGE = /^\/($|[?]|[cbp]\/)/u;

type Turn = {
  readonly to: string;
  readonly back: boolean;
  readonly link?: HTMLAnchorElement;
  readonly go: () => void;
};

type SlowTurn = { readonly to: string; readonly room: number };

let showSlow: ((turn: SlowTurn) => void) | undefined;

let motion: typeof import("./page-motion") | undefined;

let current: Turn | undefined;

let tapped: HTMLAnchorElement | undefined;

const pathOf = (place: { pathname: string; search: string }) => place.pathname + place.search;

let shown = import.meta.env.SSR ? "" : pathOf(window.location);

const rooms = new Map<string, number>();

const within = (work: Promise<boolean>, ms: number) =>
  Promise.race([work, new Promise<boolean>((resolve) => setTimeout(resolve, ms, false))]);

const settled = () =>
  new Promise<boolean>((resolve) => {
    runWithOwner(null, () => onSettled(() => resolve(true)));
  });

const pageReady = (turn: Pick<Turn, "to" | "back">) =>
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

  const from = shown;

  const swap = () => {
    const _slow = ready ? undefined : showSlow?.({ to: turn.to, room: rooms.get(turn.to) ?? 0 });

    current = undefined;
    shown = turn.to;
    turn.go();
  };

  const go = () => (current === turn ? swap() : undefined);

  return ready && motion && current === turn ? motion.play({ ...turn, from, go, settled }) : go();
};

const listenForTaps = () => {
  useBeforeLeave((event) => {
    const link = tapped;
    const url = link ? new URL(link.href) : undefined;

    tapped = undefined;

    const _started =
      url && event.to === pathOf(url) + url.hash && pathOf(url) !== shown
        ? (event.preventDefault(),
          current?.to === pathOf(url)
            ? undefined
            : void start({ to: pathOf(url), back: false, link, go: () => event.retry(true) }))
        : (current = undefined);
  });
};

const loadMotion = () =>
  import("./page-motion").then(
    (loaded) => {
      motion = loaded;

      return true;
    },
    () => false,
  );

export const usePageTurns = () => {
  const [slowTurn, setSlowTurn] = createSignal<SlowTurn>();

  onSettled(() => {
    showSlow = setSlowTurn;
    void loadMotion();
    void pageReady({ to: shown, back: false });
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
      history.init?.((value) =>
        pathOf(window.location) === shown
          ? ((current = undefined), notify(value))
          : void start({ to: pathOf(window.location), back: true, go: () => notify(value) }),
      ) ?? (() => undefined),
  };
};

export const clientHistory = import.meta.env.SSR ? undefined : pageHistory();
