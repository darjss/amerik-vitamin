import type { JSX } from "@solidjs/web";

const FRAMES = {
  thumb: "rounded-cloth p-1 shadow-lift",
  sticker: "overflow-hidden rounded-cloth p-[5%] shadow-lift",
  polaroid: "rounded-cloth p-3 shadow-lift",
  card: "stitched aspect-square rounded-cloth p-2.5 outline-ink/15",
  gallery: "stitched rounded-cloth p-4 shadow-lift outline-ink/15 md:aspect-square",
} as const;

export function PhotoPatch(props: {
  frame: keyof typeof FRAMES;
  class?: string;
  children: JSX.Element;
}) {
  return (
    <span
      data-photo={props.frame}
      class={[
        "block bg-photo transition-transform duration-300 ease-spring",
        FRAMES[props.frame],
        props.class,
      ]}
    >
      {props.children}
    </span>
  );
}
