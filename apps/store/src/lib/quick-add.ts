const HOP_MS = 620;

const SEWN_MS = 1500;

const visibleBag = (within: Document | HTMLElement) =>
  [...within.querySelectorAll<HTMLElement>("[data-bag]")].findLast(
    (bag) => bag.offsetParent !== null,
  );

const hop = (image: HTMLImageElement, bag: HTMLElement, layer: HTMLElement) => {
  const from = image.getBoundingClientRect();
  const to = bag.getBoundingClientRect();
  const copy = image.cloneNode();

  const flying = copy instanceof HTMLImageElement ? copy : undefined;

  const _flown = flying
    ? (() => {
        const x = to.left + to.width / 2 - from.left - from.width / 2;
        const y = to.top + to.height / 2 - from.top - from.height / 2;

        flying.className = "hop";
        flying.alt = "";
        flying.style.cssText = `left:${from.left}px;top:${from.top}px;width:${from.width}px;height:${from.height}px`;
        layer.appendChild(flying);

        void flying
          .animate(
            [
              { transform: "none" },
              {
                transform: `translate(${x * 0.45}px, ${Math.max(Math.min(y, 0) - 60, -from.top)}px) rotate(12deg) scale(.6)`,
                offset: 0.55,
              },
              {
                transform: `translate(${x}px, ${y}px) rotate(24deg) scale(.1)`,
                opacity: 0.6,
              },
            ],
            { duration: HOP_MS, easing: "cubic-bezier(.4,0,.5,1)" },
          )
          .finished.finally(() => flying.remove());
      })()
    : undefined;
};

export const sewAndHop = (button: HTMLElement) => {
  const image = button.closest("[data-hop]")?.querySelector("img");
  const layer = button.closest("dialog") ?? document.body;
  const bag = visibleBag(layer) ?? visibleBag(document);
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  button.classList.add("sewn");
  setTimeout(() => button.classList.remove("sewn"), SEWN_MS);

  return image && bag && !calm ? hop(image, bag, layer) : undefined;
};
