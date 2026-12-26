import type { EditOrder, OrderDetail, ProductId } from "@amerik/contracts";
import { money } from "@amerik/sdk";
import type { Failure } from "@amerik/sdk";
import { buttonClasses, cx } from "@amerik/ui";
import * as Arr from "effect/Array";
import { createSignal, createStore, For, Show, untrack } from "solid-js";
import PlusIcon from "~icons/ph/plus-bold";

import { CartLines } from "../../components/Cart";
import type { CartProduct } from "../../components/Cart";
import { Drawer, SaveButton } from "../../components/Ui";
import { ProductPicker } from "./ProductPicker";

type Draft = Record<ProductId, { readonly product: CartProduct; readonly quantity: number }>;

type ItemsProps = {
  order: OrderDetail;
  busy: boolean;
  failed: Failure | undefined;
  onSave: (lines: NonNullable<EditOrder["lines"]>) => void;
};

export function ItemsSheet(props: ItemsProps & { open: boolean; onClose: () => void }) {
  return (
    <Drawer open={props.open} title="Бараа өөрчлөх" onClose={() => props.onClose()}>
      <Show when={props.open}>
        <ItemsBody {...props} />
      </Show>
    </Drawer>
  );
}

const sumOf = (lines: ReadonlyArray<{ quantity: number; unitPrice: number }>) =>
  lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);

const draftOf = (order: OrderDetail): Draft =>
  Object.fromEntries(
    order.lines.map(({ productId, unitPrice, quantity, ...line }) => [
      productId,
      { product: { ...line, id: productId, price: unitPrice }, quantity },
    ]),
  );

function ItemsBody(props: ItemsProps) {
  const [choosing, setChoosing] = createSignal(false);
  const [draft, setDraft] = createStore<Draft>(untrack(() => draftOf(props.order)));
  const picked = () => Object.values(draft).filter((line) => line.quantity > 0);

  const add = (product: CartProduct, change: number) =>
    setDraft((next) => {
      const line = next[product.id];
      next[product.id] = {
        product: line?.product ?? product,
        quantity: Math.max(0, (line?.quantity ?? 0) + change),
      };
    });

  const total = () =>
    props.order.total -
    sumOf(props.order.lines) +
    sumOf(picked().map(({ product, quantity }) => ({ quantity, unitPrice: product.price })));

  const balance = () => total() - props.order.paid;

  const save = () => {
    const lines = picked().map(({ product, quantity }) => ({ productId: product.id, quantity }));

    return Arr.isArrayNonEmpty(lines) ? props.onSave(lines) : undefined;
  };

  return (
    <>
      <CartLines lines={picked()} onAdd={add} />
      <button
        type="button"
        class={cx(buttonClasses({ wide: true }), "mt-3")}
        onClick={() => setChoosing(true)}
      >
        <PlusIcon class="size-4" />
        Бараа нэмэх
      </button>

      <div class="num space-y-1 px-1 py-4 text-[14px] text-ink-2">
        <For each={props.order.unlinkedLines}>
          {(line) => (
            <div class="flex justify-between gap-3">
              <span class="min-w-0 truncate">
                {line.quantity} × {line.name}
              </span>
              <span class="font-semibold text-ink">{money(line.quantity * line.unitPrice)}</span>
            </div>
          )}
        </For>
        <Show when={props.order.deliveryFee > 0}>
          <div class="flex justify-between">
            <span>Хүргэлт</span>
            <span class="font-semibold text-ink">{money(props.order.deliveryFee)}</span>
          </div>
        </Show>
        <div class="flex items-baseline justify-between">
          <span>Нийт</span>
          <b class="text-[20px] font-bold text-ink">{money(total())}</b>
        </div>
        <Show when={props.order.paid > 0}>
          <div class="flex justify-between">
            <span>Төлсөн</span>
            <span class="font-semibold text-ink">{money(props.order.paid)}</span>
          </div>
        </Show>
        <div class={cx("flex justify-between font-semibold", balance() !== 0 && "text-bad")}>
          <span>{balance() < 0 ? "Буцааж өгөх" : "Төлөх үлдэгдэл"}</span>
          <span>{money(Math.abs(balance()))}</span>
        </div>
      </div>

      <SaveButton
        failed={props.failed}
        disabled={props.busy || picked().length === 0}
        onClick={save}
      >
        {picked().length === 0 ? "Бараа сонгоно уу" : "Хадгалах"}
      </SaveButton>

      <ProductPicker
        open={choosing()}
        lines={picked()}
        onAdd={(product) => add(product, 1)}
        onClose={() => setChoosing(false)}
      />
    </>
  );
}
