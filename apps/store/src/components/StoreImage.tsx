import { devImageFallback } from "@amerik/sdk/format";
import { createSignal, Show } from "solid-js";

import { storeImageSrcset, storeImageUrl } from "../lib/store-format";

export function StoreImage(props: {
  src: string | undefined;
  alt: string;
  width: number;
  eager?: boolean;
  class?: string;
}) {
  const [fallbackMode, setFallbackMode] = createSignal(false);

  const resolvedSrc = () => {
    const raw = props.src;

    return raw === undefined
      ? undefined
      : fallbackMode()
        ? devImageFallback(raw)
        : storeImageUrl(raw, props.width);
  };

  const resolvedSrcset = () => {
    const raw = props.src;

    return raw === undefined || fallbackMode() ? undefined : storeImageSrcset(raw, props.width);
  };

  return (
    <Show
      when={resolvedSrc()}
      fallback={
        <div class="flex h-full w-full items-center justify-center bg-surface text-xs font-medium tracking-wide text-ink-muted">
          Зураггүй
        </div>
      }
    >
      {(src) => (
        <img
          src={src()}
          srcset={resolvedSrcset()}
          alt={props.alt}
          width={props.width}
          height={props.width}
          loading={props.eager ? "eager" : "lazy"}
          fetchpriority={props.eager ? "high" : undefined}
          decoding="async"
          onError={() => {
            setFallbackMode(true);
          }}
          class={props.class ?? "h-full w-full object-contain"}
        />
      )}
    </Show>
  );
}
