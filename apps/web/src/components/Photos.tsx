import { createContext, createSignal, Show, useContext } from "solid-js";
import type { JSX } from "@solidjs/web";
import { imageSrcset, imageUrl } from "@amerik/sdk";
import { ProductImage } from "@amerik/ui";
import CheckIcon from "~icons/ph/check-bold";

import { cx } from "../lib/styles";

type Product = { image: string | null; name: string; brand: string; count: number };

export const Zoom = createContext<(product: Product) => void>();

export function ZoomProvider(props: { children: JSX.Element }) {
  const [shown, setShown] = createSignal<Product>();
  let dialog: HTMLDialogElement | undefined;

  const show = (product: Product) => {
    setShown(product);
    dialog?.showModal();
  };

  return (
    <Zoom value={show}>
      {props.children}
      <dialog
        ref={(element) => {
          dialog = element;
        }}
        onClose={() => setShown(undefined)}
        onClick={() => dialog?.close()}
        class="m-auto h-dvh max-h-dvh w-screen max-w-[100vw] border-0 bg-white p-6 text-ink backdrop:bg-black/40 open:grid open:place-content-center open:gap-4 open:text-center"
      >
        <Show when={shown()}>
          {(product) => (
            <>
              <Show when={product().image}>
                {(src) => (
                  <img
                    src={imageUrl(src(), 1200)}
                    srcset={imageSrcset(src(), 400)}
                    alt={`${product().brand} ${product().name}`}
                    class="max-h-[60dvh] w-full object-contain"
                  />
                )}
              </Show>
              <b class="text-[18px] font-bold">{product().name}</b>
              <span class="text-[14px] text-ink-2">
                {product().brand} · {product().count} ш
              </span>
            </>
          )}
        </Show>
      </dialog>
    </Zoom>
  );
}

export function Tile(props: {
  product: Product;
  size?: number;
  quantity?: number;
  ring?: "page" | "card";
  done?: boolean;
  still?: boolean;
  framed?: boolean;
}) {
  const zoom = useContext(Zoom);

  const box = () =>
    props.size === undefined
      ? { width: "100%", "aspect-ratio": "1" }
      : { width: `${props.size}px`, height: `${props.size}px` };

  const inside = () => (
    <>
      <Show when={props.product.image}>
        {(src) => (
          <ProductImage
            src={imageUrl(src(), (props.size ?? 120) * 2)}
            srcset={imageSrcset(src(), props.size ?? 120)}
            alt={`${props.product.brand} ${props.product.name}`}
            width={props.size ?? 120}
            height={props.size ?? 120}
            loading="lazy"
          />
        )}
      </Show>
      <Show when={props.quantity !== undefined && props.quantity > 1}>
        <span class="qty-tag">×{props.quantity}</span>
      </Show>
      <Show when={props.quantity === 1 && props.ring !== undefined}>
        <span class="qty-tag">×1</span>
      </Show>
      <Show when={props.done}>
        <span class="photo-check">
          <CheckIcon class="size-5" />
        </span>
      </Show>
    </>
  );

  const classes = () => cx("photo", props.done && "photo-done", props.framed && "photo-framed");

  return (
    <Show
      when={!props.still && props.product.image}
      fallback={
        <span class={classes()} style={box()}>
          {inside()}
        </span>
      }
    >
      <button
        type="button"
        aria-label={`${props.product.name} томоор харах`}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          zoom(props.product);
        }}
        class={cx(classes(), "z-[1] cursor-zoom-in")}
        style={box()}
      >
        {inside()}
      </button>
    </Show>
  );
}
