import type { ProductId } from "@amerik/contracts";
import { For, Repeat, Show } from "solid-js";
import type { JSX } from "@solidjs/web";

import { PhotoPatch } from "../ui/Photo";
import { StoreImage } from "./StoreImage";

export type Bottle = {
  readonly id: ProductId;
  readonly name: string;
  readonly image: string | null;
  readonly quantity: number;
};

export const toBottle = (item: {
  readonly product: {
    readonly id: ProductId;
    readonly nameMn: string;
    readonly image: string | null;
  };
  readonly quantity: number;
}): Bottle => ({
  id: item.product.id,
  name: item.product.nameMn,
  image: item.product.image,
  quantity: item.quantity,
});

export function MiniBag(props: { bottles: ReadonlyArray<Bottle> }) {
  return (
    <span data-bag="" class="-mt-7 block w-17">
      <BagMouth class="h-12" bottles={props.bottles} shown={3} late={420} />
      <span class="bag-front block h-6 [--rim:7px]" />
    </span>
  );
}

const WIDTHS = [37, 31, 28, 25, 23, 22, 21] as const;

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
  const width = WIDTHS[Math.min(inRow, WIDTHS.length) - 1] ?? 21;
  const gap = Math.min(width * 0.96, (SPREAD - width) / Math.max(1, inRow - 1));

  return {
    deep: deep ? 1 : 0,
    width: deep ? width * 0.94 : width,
    x: (place - (inRow - 1) / 2) * gap,
  };
};

function BottleCard(props: { bottle: Bottle }) {
  return (
    <PhotoPatch frame="sticker" class="h-full">
      <Show
        when={props.bottle.image}
        fallback={
          <span class="line-clamp-5 text-xs leading-tight font-semibold break-words">
            {props.bottle.name}
          </span>
        }
      >
        {(src) => (
          <StoreImage
            src={src()}
            alt=""
            width={240}
            breakpoints={PHOTO_BREAKPOINTS}
            sizes="130px"
            eager
            class="h-full w-full object-contain object-bottom"
          />
        )}
      </Show>
    </PhotoPatch>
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
    <div class={["bag-mouth", props.class]} aria-hidden="true" onClick={pick}>
      <i class="lid" />
      <For each={shown()} keyed={(bottle) => bottle.id}>
        {(bottle, index) => {
          const at = () => seat(index(), shown().length);

          return (
            <div
              data-bottle={bottle().id}
              class={["bottle", { picked: props.picked === bottle().id }]}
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
                {(quantity) => (
                  <b class="absolute -top-2.5 -right-1.5 min-w-7 animate-bump rounded-full bg-butter px-1.5 text-center text-sm leading-7 font-black tabular-nums shadow-lift">
                    {quantity}
                  </b>
                )}
              </Show>
            </div>
          );
        }}
      </For>
      {props.children}
    </div>
  );
}
