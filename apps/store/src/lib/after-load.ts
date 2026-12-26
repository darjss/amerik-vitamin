import type { LinkPreload } from "@solidjs/router";

const idle = () =>
  new Promise<void>((resolve) => {
    const _asked =
      "requestIdleCallback" in window
        ? window.requestIdleCallback(() => resolve())
        : setTimeout(resolve, 200);
  });

const loaded = () =>
  new Promise<void>((resolve) => {
    const _waiting =
      document.readyState === "complete"
        ? resolve()
        : window.addEventListener("load", () => resolve(), { once: true });
  });

const calmDown = () => loaded().then(idle);

const savesData = () =>
  navigator.connection?.saveData === true || /2g/u.test(navigator.connection?.effectiveType ?? "");

export const warmAfterLoad = <Warmed>(work: () => Promise<Warmed>) => {
  void calmDown()
    .then(() => (savesData() ? undefined : work()))
    .then(
      () => undefined,
      () => undefined,
    );
};

export const onceLoaded =
  (strategy: LinkPreload): LinkPreload =>
  (context) =>
    strategy({
      ...context,
      preload: (url, data) => void calmDown().then(() => context.preload(url, data)),
    });
