import type { CutoutCharm, PhotoCutout } from "@amerik/contracts";
import { Show } from "solid-js";

import { Art } from "../components/Art";

const CHARMS: Record<
  CutoutCharm,
  { readonly art: string; readonly width: number; readonly height: number; readonly size: string }
> = {
  fish: { art: "p1", width: 132, height: 83, size: "w-[23%]" },
  crystal: { art: "p2", width: 132, height: 122, size: "w-[21%]" },
  sun: { art: "p3", width: 132, height: 122, size: "w-[21%]" },
  orange: { art: "p4", width: 132, height: 129, size: "w-[21%]" },
  bolt: { art: "p5", width: 132, height: 188, size: "w-[15%]" },
  moon: { art: "s4", width: 230, height: 220, size: "w-[23%]" },
};

const SIDES = {
  left: "left-[3%] -rotate-8",
  right: "right-[4%] rotate-9",
} as const;

export function Tabletop(props: {
  cutout: PhotoCutout;
  alt: string;
  sizes: string;
  tagged: boolean;
  priority?: boolean;
  eager?: boolean;
}) {
  const charm = () =>
    props.cutout.charm === null || (props.tagged && props.cutout.side === "left")
      ? undefined
      : CHARMS[props.cutout.charm];

  return (
    <>
      <span aria-hidden="true" class="tabletop absolute inset-x-0 bottom-0 h-[27%]" />
      <span data-photo="cutout" class="relative block aspect-square">
        <span
          aria-hidden="true"
          class="contact-shadow absolute inset-x-[14%] bottom-[2.5%] h-[9%]"
        />
        <img
          src={`${props.cutout.image}-360.webp`}
          srcset={`${props.cutout.image}-360.webp 360w, ${props.cutout.image}-720.webp 720w`}
          sizes={props.sizes}
          alt={props.alt}
          width={360}
          height={360}
          loading={props.priority || props.eager ? "eager" : "lazy"}
          fetchpriority={props.priority ? "high" : undefined}
          decoding="async"
          class="relative h-[94%] w-full origin-bottom object-contain object-bottom transition-transform duration-300 ease-spring group-hover:scale-103 group-hover:-rotate-2"
        />
      </span>
      <Show when={charm()}>
        {(drawn) => (
          <span
            aria-hidden="true"
            class={["absolute bottom-[4%]", drawn().size, SIDES[props.cutout.side]]}
          >
            <Art
              name={drawn().art}
              width={drawn().width}
              height={drawn().height}
              eager={props.eager}
              class="h-auto w-full"
            />
          </span>
        )}
      </Show>
    </>
  );
}
