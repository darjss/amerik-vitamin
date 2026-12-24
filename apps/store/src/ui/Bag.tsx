import type { ProductId } from "@amerik/contracts";
import { createSignal, For, onSettled, Repeat, Show } from "solid-js";
import type { JSX } from "@solidjs/web";

import type { CartProductSeed } from "../lib/cart";
import { PhotoPatch } from "./Photo";
import { Art } from "../components/Art";
import { StoreImage } from "../components/StoreImage";
import styles from "./bag.module.css";

export type Bottle = {
  readonly id: ProductId;
  readonly name: string;
  readonly image: string | null;
  readonly quantity: number;
};

export const toBottle = (item: {
  readonly product: CartProductSeed;
  readonly quantity: number;
}): Bottle => ({
  id: item.product.id,
  name: item.product.nameMn,
  image: item.product.image,
  quantity: item.quantity,
});

const WIDTHS = [40, 35, 32, 30, 27, 25, 23] as const;

const PHOTO_BREAKPOINTS = [180, 240, 360] as const;

const TILTS = ["-4deg", "2deg", "-2deg", "4deg", "-3deg"] as const;

const SHOWN = 14;

const SPREAD = 80;

const DROP_GAP_MS = 45;

const seat = (index: number, total: number) => {
  const back = total > 5 ? Math.floor(total / 2) : 0;
  const deep = index < back;
  const inRow = deep ? back : total - back;
  const place = deep ? index : index - back;
  const width = WIDTHS[Math.min(inRow, WIDTHS.length) - 1] ?? 23;
  const gap = Math.min(width * 0.96, (SPREAD - width) / Math.max(1, inRow - 1));

  return {
    deep: deep ? 1 : 0,
    width: deep ? width * 0.94 : width,
    x: (place - (inRow - 1) / 2) * gap,
  };
};

function BottleCard(props: { bottle: Bottle }) {
  const [loaded, setLoaded] = createSignal(false);
  let card!: HTMLSpanElement;

  onSettled(() => {
    const photo = card.querySelector("img");
    const _cached = photo?.complete && photo.naturalWidth > 0 ? setLoaded(true) : undefined;
  });

  return (
    <span ref={card} class="block h-full">
      <PhotoPatch frame="sticker" class="h-full">
        <Show when={!loaded()}>
          <span class={styles.name}>{props.bottle.name}</span>
        </Show>
        <Show when={props.bottle.image}>
          {(src) => (
            <StoreImage
              src={src()}
              alt=""
              width={240}
              breakpoints={PHOTO_BREAKPOINTS}
              sizes="130px"
              eager
              class="h-full w-full object-contain object-bottom"
              onLoad={() => setLoaded(true)}
            />
          )}
        </Show>
      </PhotoPatch>
    </span>
  );
}

export const LEAVING = styles.leaving;

export function BagFront(props: {
  ref?: (element: HTMLDivElement) => void;
  slim?: boolean;
  focusable?: boolean;
  class?: string;
  children?: JSX.Element;
}) {
  return (
    <div
      ref={props.ref}
      tabindex={props.focusable ? "-1" : undefined}
      class={[styles.front, "outline-0", props.slim ? "[--rim:7px]" : "", props.class]}
    >
      {props.children}
    </div>
  );
}

export function BagLines(props: { children: JSX.Element }) {
  return <div class={styles.lines}>{props.children}</div>;
}

export function BagSun() {
  return (
    <span class={styles.sun}>
      <Art name="s6" width={300} height={214} eager />
    </span>
  );
}

export function BagMouth(props: {
  bottles: ReadonlyArray<Bottle>;
  shown?: number;
  copies?: number;
  late?: number;
  picked?: ProductId;
  onPick?: (id: ProductId) => void;
  class?: string;
  children?: JSX.Element;
}) {
  const shown = () => props.bottles.slice(-(props.shown ?? SHOWN));

  const pick = (event: MouseEvent) => {
    const slot =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>("[data-bottle]")
        : undefined;

    const bottle = props.bottles.find((entry) => entry.id === slot?.dataset.bottle);

    return bottle ? props.onPick?.(bottle.id) : undefined;
  };

  return (
    <div class={[styles.mouth, props.class]} aria-hidden="true" onClick={pick}>
      <i class={styles.lid} />
      <For each={shown()} keyed={(bottle) => bottle.id}>
        {(bottle, index) => {
          const at = () => seat(index(), shown().length);

          return (
            <div
              data-bottle={bottle().id}
              class={[styles.bottle, { [styles.picked]: props.picked === bottle().id }]}
              style={{
                "--deep": String(at().deep),
                "--w": String(at().width),
                "--x": String(at().x),
                "--late": `${(props.late ?? 0) + index() * DROP_GAP_MS}ms`,
                "--tilt": TILTS[index() % TILTS.length],
              }}
            >
              <Repeat count={Math.min(bottle().quantity, props.copies ?? 1) - 1}>
                {() => (
                  <span>
                    <BottleCard bottle={bottle()} />
                  </span>
                )}
              </Repeat>
              <span>
                <BottleCard bottle={bottle()} />
              </span>
              <Show
                when={props.copies && bottle().quantity > 1 ? bottle().quantity : undefined}
                keyed
              >
                {(quantity) => <b class={styles.count}>{quantity}</b>}
              </Show>
            </div>
          );
        }}
      </For>
      {props.children}
    </div>
  );
}
