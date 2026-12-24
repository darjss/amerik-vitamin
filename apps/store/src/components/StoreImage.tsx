import { responsiveImageProps } from "@amerik/sdk/format";
import { createSignal, Show } from "solid-js";

export function StoreImage(props: {
  src: string | undefined;
  alt: string;
  width: number;
  sizes?: string;
  breakpoints?: ReadonlyArray<number>;
  priority?: boolean;
  eager?: boolean;
  class?: string;
  onLoad?: () => void;
}) {
  const [fallbackMode, setFallbackMode] = createSignal(false);

  const image = (src: string) => {
    const attrs = responsiveImageProps({
      src,
      width: props.width,
      sizes: props.sizes,
      breakpoints: props.breakpoints,
      priority: props.priority,
      eager: props.eager,
    });

    return fallbackMode() ? { ...attrs, src, srcset: undefined } : attrs;
  };

  return (
    <Show
      when={props.src}
      fallback={
        <div class="flex h-full w-full items-center justify-center bg-surface text-sm text-ink-muted">
          Зураггүй
        </div>
      }
    >
      {(src) => (
        <img
          {...image(src())}
          alt={props.alt}
          onLoad={() => props.onLoad?.()}
          onError={() => {
            setFallbackMode(true);
          }}
          class={props.class ?? "h-full w-full object-contain"}
        />
      )}
    </Show>
  );
}
