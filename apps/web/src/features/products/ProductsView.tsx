import type { ProductLabel, StockLevel } from "@amerik/contracts";
import * as Match from "effect/Match";
import { createSignal, For, Show, untrack } from "solid-js";
import MinusIcon from "~icons/ph/minus-bold";
import PlusIcon from "~icons/ph/plus-bold";

import { digits, money, thousands } from "@amerik/sdk";
import type { Failure } from "@amerik/sdk";
import { cx } from "@amerik/ui";
import type { BadgeTone } from "@amerik/ui";

import { Drawer, SaveButton, Segmented } from "../../components/Ui";

export const shelfCount = ({
  stock,
  soldOnShelf,
}: {
  readonly stock: number | null;
  readonly soldOnShelf: number;
}) => Math.max(0, (stock ?? 0) + soldOnShelf);

export const stockText = (stock: number | null) =>
  Match.value(stock).pipe(
    Match.when(null, () => "Тоолоогүй"),
    Match.when(0, () => "Дууссан"),
    Match.orElse((count) => `${count} ш`),
  );

export const stockTone: Record<StockLevel, BadgeTone> = {
  out: "owe",
  low: "wait",
  unknown: "neutral",
  ok: "ok",
};

export const PRICE_STEP = 5000;

export const marginLabel = (price: number, cost: number | null) =>
  cost === null || price <= 0 ? "—" : `${Math.round(((price - cost) / price) * 100)}%`;

export function Stepper(props: {
  value: number;
  onChange: (value: number) => void;
  min: number;
  price?: boolean;
  size: "lg" | "sm";
  label: string;
}) {
  const step = () => (props.price ? PRICE_STEP : 1);
  const large = () => props.size === "lg";

  const buttonClass = () =>
    cx(
      "btn btn-quiet btn-icon",
      large() ? "size-14 rounded-full" : "size-9 rounded-[var(--radius)]",
    );

  return (
    <div class={cx("flex items-center", large() ? "gap-3" : "gap-1.5")}>
      <button
        type="button"
        aria-label={props.price ? `${thousands(PRICE_STEP)}₮ хасах` : "Хасах"}
        disabled={props.value <= props.min}
        onClick={() => props.onChange(Math.max(props.min, props.value - step()))}
        class={buttonClass()}
      >
        <MinusIcon class={large() ? "size-5" : "size-4"} />
      </button>
      <input
        inputmode="numeric"
        aria-label={props.label}
        value={props.price ? (props.value === 0 ? "" : `${thousands(props.value)}₮`) : props.value}
        onInput={(event) => props.onChange(Number(digits(event.currentTarget.value)))}
        class={cx(
          "input num min-w-0 flex-1 text-center font-bold",
          large() ? "h-14 text-[26px]" : "h-9 px-1 text-[15px]",
        )}
      />
      <button
        type="button"
        aria-label={props.price ? `${thousands(PRICE_STEP)}₮ нэмэх` : "Нэмэх"}
        onClick={() => props.onChange(props.value + step())}
        class={buttonClass()}
      >
        <PlusIcon class={large() ? "size-5" : "size-4"} />
      </button>
    </div>
  );
}

type NumberProps = {
  start: number;
  price?: boolean;
  min?: number;
  busy: boolean;
  failed: Failure | undefined;
  onSave: (value: number) => void;
};

export function NumberSheet(
  props: NumberProps & { open: boolean; title: string; prompt: string; onClose: () => void },
) {
  return (
    <Drawer open={props.open} title={props.title} prompt={props.prompt} onClose={props.onClose}>
      <Show when={props.open}>
        <NumberInput {...props} />
      </Show>
    </Drawer>
  );
}

export type StockMode = "count" | "receive";

type StockProps = {
  busy: boolean;
  failed: Failure | undefined;
  onCount: (counted: number) => void;
  onReceive: (received: number) => void;
};

type StockProduct = {
  nameMn: string;
  brand: string;
  count: number;
  stock: number | null;
  soldOnShelf: number;
};

export function StockSheet(
  props: StockProps & {
    product: StockProduct | undefined;
    mode: StockMode;
    onClose: () => void;
  },
) {
  return (
    <Drawer
      open={props.product !== undefined}
      title={props.product?.nameMn ?? ""}
      onClose={props.onClose}
    >
      <Show when={props.product} keyed>
        {(product) => <StockBody {...props} product={product} />}
      </Show>
    </Drawer>
  );
}

function StockBody(props: StockProps & { product: StockProduct; mode: StockMode }) {
  const [mode, setMode] = createSignal(untrack(() => props.mode));

  return (
    <>
      <div class="-mt-1 pb-4">
        <Segmented
          options={[
            ["count", "Тоолсон"],
            ["receive", "Ирсэн"],
          ]}
          value={mode()}
          onChange={setMode}
        />
      </div>
      <Show when={mode()} keyed>
        {(current) => (
          <>
            <p class="-mt-1 pb-4 text-[13.5px] text-ink-2">
              {current === "count"
                ? `${props.product.brand} · ${props.product.count} ш. Тавиур дээр хэд байна? Зарагдсан ч уутлаагүй савыг оруулж тоол, систем өөрөө хасна.`
                : `Хэдэн ширхэг ирсэн бэ? Одоо ${stockText(props.product.stock)}.`}
            </p>
            <NumberInput
              start={current === "count" ? shelfCount(props.product) : 1}
              min={current === "count" ? 0 : 1}
              busy={props.busy}
              failed={props.failed}
              onSave={current === "count" ? props.onCount : props.onReceive}
            />
          </>
        )}
      </Show>
    </>
  );
}

function NumberInput(props: NumberProps) {
  const [value, setValue] = createSignal(untrack(() => props.start));

  return (
    <>
      <div class="pb-5">
        <Stepper
          value={value()}
          onChange={setValue}
          min={props.min ?? (props.price ? PRICE_STEP : 1)}
          price={props.price}
          size="lg"
          label={props.price ? "Үнэ" : "Тоо"}
        />
      </div>
      <SaveButton
        failed={props.failed}
        disabled={
          props.busy ||
          value() < (props.min ?? 1) ||
          (props.price === true && value() === props.start)
        }
        onClick={() => props.onSave(value())}
      >
        {props.price && value() > 0 ? `${money(value())} болгох` : "Хадгалах"}
      </SaveButton>
    </>
  );
}

export function FactsTable(props: { label: ProductLabel }) {
  return (
    <div class="grid gap-1.5">
      <p class="text-[13.5px] text-ink-2">Нэг удаагийн хэмжээ: {props.label.servingSize}</p>
      <Show when={props.label.facts.length > 0}>
        <table class="num w-full border-collapse text-[14px]">
          <thead class="text-[12.5px] text-ink-3">
            <tr>
              <th class="py-1.5 text-left font-medium" />
              <th class="py-1.5 text-right font-medium">Хэмжээ</th>
              <th class="py-1.5 pl-3 text-right font-medium">%DV</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            <For each={props.label.facts} keyed={false}>
              {(fact) => (
                <tr>
                  <td class="py-2 pr-3">{fact().name}</td>
                  <td class="py-2 text-right font-semibold whitespace-nowrap">{fact().amount}</td>
                  <td class="py-2 pl-3 text-right whitespace-nowrap text-ink-3">
                    {fact().dailyValue ?? ""}
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
        <Show when={props.label.facts.some((fact) => fact.dailyValue?.includes("†"))}>
          <p class="text-[12px] text-ink-3">† Өдрийн хэрэгцээ тогтоогоогүй</p>
        </Show>
      </Show>
    </div>
  );
}
