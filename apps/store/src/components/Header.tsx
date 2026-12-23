import { lazy, Loading, Show } from "solid-js";
import mark from "../assets/print/mark.svg";
import { useCart } from "../lib/cart";
import type { CutoffConfig } from "../lib/store-format";
import { formatCutoffTime } from "../lib/store-format";

const Saved = lazy(() => import("./Saved").then((mod) => ({ default: mod.Saved })));

export function Header(props: { config?: CutoffConfig; beforeCutoff?: boolean }) {
  const cart = useCart();

  return (
    <header class="topline">
      <a href="/">
        <img src={mark} alt="" width="48" height="48" />
        Америк витамин
      </a>
      <a href="/c/all">Бүтээгдэхүүн</a>
      <a
        href="/shipping"
        title={
          props.config
            ? `Өдөр бүр ${formatCutoffTime(props.config)} хүртэл захиалбал өдөрт нь хүргэнэ`
            : undefined
        }
      >
        Хүргэлт
      </a>
      <div>
        <a aria-label="Хайх" href="/#shelf">
          <svg viewBox="0 0 24 24">
            <circle cx="10" cy="10" r="7" />
            <path d="m15 15 7 7" />
          </svg>
        </a>
        <button type="button" onClick={() => cart.openCart()} aria-label="Сагс нээх">
          <svg viewBox="0 0 24 24">
            <path d="M2 9h20l-3 12H5zM7 9l5-7 5 7m-8 4v4m6-4v4" />
          </svg>
          {cart.state.items.reduce((sum, item) => sum + item.quantity, 0)}
        </button>
        <button type="button" aria-label="Миний жагсаалт" onClick={() => cart.setListOpen(true)}>
          <svg viewBox="0 0 24 24">
            <path d="M12 21C9 18 2 14 2 8a5.2 5.2 0 0 1 10-2 5.2 5.2 0 0 1 10 2c0 6-7 10-10 13Z" />
          </svg>
          {cart.saved().length}
        </button>
      </div>
      <Show when={cart.listOpen()}>
        <Loading fallback={null}>
          <Saved />
        </Loading>
      </Show>
    </header>
  );
}
