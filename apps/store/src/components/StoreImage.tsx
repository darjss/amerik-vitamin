import { responsiveImageProps } from "@amerik/sdk/format";
import { createSignal, Show } from "solid-js";

export function StoreImage(props: {
  src: string | undefined;
  alt: string;
  width: number;
  breakpoints?: ReadonlyArray<number>;
  sizes?: string;
  priority?: boolean;
  eager?: boolean;
  class?: string;
}) {
  const [fallbackMode, setFallbackMode] = createSignal(false);

  const imgProps = () => {
    const raw = props.src;

    return raw === undefined
      ? undefined
      : fallbackMode()
        ? {
            src: raw,
            srcset: undefined,
            sizes: undefined,
            width: props.width,
            height: props.width,
            loading: (props.priority || props.eager ? "eager" : "lazy") as "eager" | "lazy",
            decoding: "async" as const,
            fetchpriority: (props.priority ? "high" : undefined) as "high" | undefined,
          }
        : responsiveImageProps({
            src: raw,
            width: props.width,
            breakpoints: props.breakpoints,
            sizes: props.sizes,
            priority: props.priority,
            eager: props.eager,
          });
  };

  return (
    <Show
      when={imgProps()}
      fallback={
        <div class="flex h-full w-full items-center justify-center bg-surface text-xs font-medium tracking-wide text-ink-muted">
          Зураггүй
        </div>
      }
    >
      {(resolved) => (
        <img
          src={resolved().src}
          srcset={resolved().srcset}
          sizes={resolved().sizes}
          alt={props.alt}
          width={resolved().width}
          height={resolved().height}
          loading={resolved().loading}
          fetchpriority={resolved().fetchpriority}
          decoding={resolved().decoding}
          onError={() => {
            setFallbackMode(true);
          }}
          class={props.class ?? "h-full w-full object-contain"}
        />
      )}
    </Show>
  );
}
