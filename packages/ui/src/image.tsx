import { Show } from "solid-js";

import { cx } from "./cx";

export function ProductImage(props: {
  src: string | null | undefined;
  srcset?: string;
  sizes?: string;
  alt: string;
  width: number;
  height: number;
  fetchpriority?: "high" | "low" | "auto";
  loading?: "lazy" | "eager";
  class?: string;
}) {
  return (
    <Show when={props.src}>
      {(src) => (
        <img
          src={src()}
          srcset={props.srcset}
          sizes={props.sizes}
          alt={props.alt}
          width={props.width}
          height={props.height}
          fetchpriority={props.fetchpriority}
          loading={props.loading ?? "lazy"}
          decoding="async"
          class={cx("object-contain", props.class)}
        />
      )}
    </Show>
  );
}
