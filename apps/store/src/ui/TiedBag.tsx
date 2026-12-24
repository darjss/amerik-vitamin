import { createSignal, onSettled } from "solid-js";

import { Art } from "../components/Art";
import { BagFront, BagMouth } from "./Bag";
import type { Bottle } from "./Bag";
import styles from "./tied.module.css";

const PHOTO_WAIT_MS = 1500;

export function TiedBag(props: { bottles: ReadonlyArray<Bottle>; still: boolean }) {
  const [ready, setReady] = createSignal(false);
  let scene!: HTMLDivElement;

  onSettled(() => {
    const photos = [...scene.querySelectorAll<HTMLImageElement>("[data-bottle] img")];
    const wait = setTimeout(() => setReady(true), PHOTO_WAIT_MS);

    void Promise.allSettled(photos.map((photo) => photo.decode())).then(() => setReady(true));

    return () => clearTimeout(wait);
  });

  return (
    <div
      ref={scene}
      class={[styles.tying, { [styles.still]: props.still, [styles.ready]: ready() }]}
      aria-hidden="true"
    >
      <span class={styles.cheer}>
        <Art name="cheer" width={240} height={228} eager />
      </span>
      <img src="/sewn/bag-tied.avif" alt="" width={449} height={361} class={styles.tied} />
      <div class={styles.packing}>
        <BagMouth class="flex-1" bottles={props.bottles} copies={2} late={150} />
        <BagFront />
      </div>
      <svg class={styles.cinch} viewBox="0 0 200 120" fill="none">
        <path pathLength="1" d="M4 62Q100 54 196 62" />
        <path pathLength="1" d="M100 4v114" />
        <path
          pathLength="1"
          d="M100 60C62 22 34 44 58 60S92 64 100 60C138 22 166 44 142 60S108 64 100 60M100 60L78 92M100 60L122 92"
        />
      </svg>
    </div>
  );
}
