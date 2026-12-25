import { responsiveImageProps } from "@amerik/sdk/format";
import { createSignal, onSettled, Show } from "solid-js";

export function StoreImage(props: {
  src: string | undefined;
  alt: string;
  width: number;
  sizes?: string;
  breakpoints?: ReadonlyArray<number>;
  priority?: boolean;
  eager?: boolean;
  class?: string;
  hasPlaceholder?: boolean;
  onLoad?: () => void;
}) {
  const [failedSrc, setFailedSrc] = createSignal<string>();
  const [brokenSrc, setBrokenSrc] = createSignal<string>();
  let element: HTMLImageElement | undefined;

  const fallbackMode = () => props.src !== undefined && failedSrc() === props.src;

  const isBroken = () => props.src !== undefined && brokenSrc() === props.src;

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

  const handleError = () => {
    const current = props.src;
    const attrs = image();

    const canFallback =
      attrs !== undefined && (attrs.srcset !== undefined || attrs.src !== current);

    const _next =
      current === undefined
        ? undefined
        : !fallbackMode() && canFallback
          ? setFailedSrc(current)
          : setBrokenSrc(current);
  };

  onSettled(() => {
    const _missed =
      element && element.complete && element.naturalWidth === 0 && element.currentSrc.length > 0
        ? handleError()
        : undefined;
  });

  return (
    <Show
      when={isBroken() && !props.hasPlaceholder ? undefined : image()}
      fallback={
        <div class="flex h-full w-full items-center justify-center bg-surface text-sm text-ink-muted">
          Зураггүй
        </div>
      }
    >
      {(attrs) => (
        <img
          ref={(node) => {
            element = node;
          }}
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
          onError={handleError}
          class={[
            props.class ?? "h-full w-full object-contain",
            "text-transparent",
            isBroken() ? "opacity-0" : undefined,
          ]}
        />
      )}
    </Show>
  );
}
