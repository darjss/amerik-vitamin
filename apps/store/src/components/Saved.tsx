import { money } from "@amerik/sdk/format";
import { createMemo, For, onSettled, Show } from "solid-js";
import { savedProducts } from "../frames/catalog-frame";
import { useCart } from "../lib/cart";
import { StoreImage } from "./StoreImage";

export function Saved() {
  const cart = useCart();
  let dialog!: HTMLDialogElement;
  const products = createMemo(() => savedProducts(cart.saved()));
  onSettled(() => {
    dialog.showModal();
  });

  const download = () => {
    const canvas = document.createElement("canvas");
    canvas.width = 960;
    canvas.height = 150 + products().length * 108;
    const ctx = canvas.getContext("2d");

    const _draw =
      ctx &&
      (() => {
        ctx.fillStyle = "#fff1d2";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = "#bc441f";
        ctx.font = "italic bold 52px Georgia";
        ctx.fillText("Amerik Vitamin", 40, 74);
        ctx.fillStyle = "#271e14";
        ctx.font = "26px sans-serif";
        ctx.fillText("amerikvitamin.mn", 670, 72);
        products().forEach((item, i) => {
          const y = 148 + i * 108;
          ctx.font = "bold 29px sans-serif";
          ctx.fillText(item.brandName, 40, y);
          ctx.fillText(money(item.price), 755, y);
          ctx.font = "25px sans-serif";
          ctx.fillText(item.nameMn, 40, y + 40, 880);
        });
        const link = document.createElement("a");
        link.download = "Amerik-Vitamin.png";
        link.href = canvas.toDataURL();
        link.click();
      })();
  };

  return (
    <dialog
      class="notebook"
      ref={dialog}
      onClose={() => cart.setListOpen(false)}
      aria-label="Хадгалсан бараа"
    >
      <button class="close" type="button" aria-label="Хаах" onClick={() => dialog.close()}>
        ×
      </button>
      <h2>Хадгалсан бараа</h2>
      <For each={products()} fallback={<p>Барааны зүрхэн дээр дарвал энд хадгалагдана.</p>}>
        {(item) => (
          <div class="saved-row">
            <a href={`/p/${item.slug}`} onClick={() => dialog.close()}>
              <StoreImage src={item.image ?? undefined} width={90} alt="" class="w-14" />
              <span>
                {item.nameMn}
                <br />
                <b>{money(item.price)}</b>
              </span>
            </a>
            <button type="button" aria-label="Хасах" onClick={() => cart.toggleSaved(item.slug)}>
              ×
            </button>
          </div>
        )}
      </For>
      <Show when={products().length}>
        <button type="button" class="cloth mt-6 w-full" onClick={download}>
          Жагсаалтаа зургаар татах
        </button>
      </Show>
    </dialog>
  );
}
