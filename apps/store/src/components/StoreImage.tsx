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

  const image = () =>
    props.src === undefined
      ? undefined
      : responsiveImageProps({
          src: props.src,
          width: props.width,
          sizes: props.sizes,
          breakpoints: props.breakpoints,
          priority: props.priority,
          eager: props.eager,
        });

  return (
    <Show
      when={image()}
      fallback={
        <div class="flex h-full w-full items-center justify-center bg-surface text-sm text-ink-muted">
          Зураггүй
        </div>
      }
    >
      {(attrs) => (
        <img
          src={fallbackMode() ? props.src : attrs().src}
          srcset={fallbackMode() ? undefined : attrs().srcset}
          sizes={attrs().sizes}
          alt={props.alt}
          width={attrs().width}
          height={attrs().height}
          loading={attrs().loading}
          fetchpriority={attrs().fetchpriority}
          decoding={attrs().decoding}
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
