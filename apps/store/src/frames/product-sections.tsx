import type {
  ProductLabel,
  StoreConfigView,
  StoreProductCard,
  StoreProductDetail,
} from "@amerik/contracts";
import { money } from "@amerik/sdk/format";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";

import { potencyNumber, siblingCollection, inCollection } from "../lib/collections";
import { countText, formatCutoffTime, formText, supply } from "../lib/store-format";
import { StaticBottleImage } from "./frame-helpers";

const LABEL_WORDS = new Map([
  ["none", "Байхгүй"],
  ["gluten", "Цавуулаг"],
  ["dairy", "Сүү"],
  ["milk", "Сүү"],
  ["lactose", "Лактоз"],
  ["soy", "Шар буурцаг"],
  ["wheat", "Улаан буудай"],
  ["egg", "Өндөг"],
  ["eggs", "Өндөг"],
  ["fish", "Загас"],
  ["shellfish", "Хясаа, хавч"],
  ["crustacean shellfish", "Хясаа, хавч"],
  ["peanut", "Газрын самар"],
  ["peanuts", "Газрын самар"],
  ["tree nuts", "Самар"],
  ["nuts", "Самар"],
  ["sesame", "Гүнжид"],
  ["corn", "Эрдэнэ шиш"],
  ["yeast", "Мөөгөнцөр"],
  ["sugar", "Элсэн чихэр"],
  ["added sugar", "Нэмэлт чихэр"],
  ["gmo", "ГМО"],
  ["gmos", "ГМО"],
  ["coconut", "Кокос"],
  ["gelatin", "Желатин"],
  ["preservatives", "Хадгалалтын бодис"],
  ["artificial colors", "Хиймэл будагч"],
  ["artificial flavors", "Хиймэл амтлагч"],
  ["artificial sweeteners", "Хиймэл чихэрлэг"],
  ["fillers", "Дүүргэгч"],
]);

const labelWords = (words: ReadonlyArray<string>) =>
  words.map((word) => LABEL_WORDS.get(word.trim().toLowerCase()) ?? word).join(", ");

export function KeyFacts(props: { product: StoreProductDetail }) {
  const amounts = () => supply(props.product);

  const rows = () =>
    [
      { label: "Савандаа", value: countText(props.product) },
      { label: "Хүрэх хугацаа", value: amounts().days ? `${amounts().days} хоног` : null },
      {
        label: "Өдрийн зардал",
        value: amounts().perDay === undefined ? null : money(amounts().perDay ?? 0),
      },
      { label: "Нэг удаагийн хэмжээнд", value: props.product.potency },
    ].flatMap((row) => (row.value ? [{ label: row.label, value: row.value }] : []));

  return (
    <dl class="facts">
      <For each={rows()} keyed={false}>
        {(row) => (
          <div>
            <dt>{row().label}</dt>
            <dd>{row().value}</dd>
          </div>
        )}
      </For>
    </dl>
  );
}

export function DeliveryBox(props: { config: StoreConfigView }) {
  return (
    <div class="patch space-y-2 px-5 py-4 text-[15px] leading-snug">
      <p>
        <b>Хүргэлт {money(props.config.deliveryFee)}.</b> {formatCutoffTime(props.config)}-аас өмнө
        төлбөл өнөөдөр, дараа нь төлбөл маргааш гарна.
      </p>
      <p>
        <b>Орон нутаг руу</b> замын унаагаар явуулна.
      </p>
      <p>
        <b>Төлбөр:</b> дансаар шилжүүлэх эсвэл QPay.
      </p>
      <p>
        <a class="stitch" href="/shipping">
          Хүргэлт
        </a>{" "}
        <a class="stitch ml-3" href="/returns-refunds">
          Буцаалт
        </a>
      </p>
    </div>
  );
}

const MAX_SIBLINGS = 6;

export const siblingsOf = (
  product: StoreProductCard,
  products: ReadonlyArray<StoreProductCard>,
) => {
  const collection = siblingCollection(product);

  const others = products
    .filter(
      (other) =>
        other.id !== product.id &&
        other.stock !== 0 &&
        (collection ? inCollection(other, collection) : other.line === product.line),
    )
    .toSorted(
      (a, b) =>
        Number(b.line === product.line) - Number(a.line === product.line) ||
        Math.abs(potencyNumber(a) - potencyNumber(product)) -
          Math.abs(potencyNumber(b) - potencyNumber(product)) ||
        a.price - b.price,
    )
    .slice(0, MAX_SIBLINGS - 1);

  return {
    collection,
    rows: [product, ...others].toSorted(
      (a, b) => potencyNumber(a) - potencyNumber(b) || a.price - b.price,
    ),
  };
};

export function SiblingTable(props: {
  product: StoreProductCard;
  rows: ReadonlyArray<StoreProductCard>;
  collection: string | undefined;
}) {
  return (
    <Show when={props.rows.length > 1}>
      <section class="mt-14">
        <h2 class="mid">Төстэй бараатай харьцуулах</h2>
        <div class="patch mt-4 overflow-x-auto px-5 py-3">
          <table class="compare">
            <thead>
              <tr class="text-[14px] text-ink-muted">
                <th>Бараа</th>
                <th>Хэмжээ</th>
                <th>Үнэ</th>
                <th>Өдөрт</th>
                <th>Савандаа</th>
                <th>Хүрэх хугацаа</th>
              </tr>
            </thead>
            <tbody>
              <For each={props.rows} keyed={(row) => row.id}>
                {(row) => {
                  const amounts = () => supply(row());
                  const here = () => row().id === props.product.id;

                  return (
                    <tr data-here={here() ? "" : undefined}>
                      <td>
                        <a href={`/p/${row().slug}`} class="flex items-center gap-3">
                          <span class="h-14 w-11 flex-none">
                            <StaticBottleImage
                              src={row().images[0]}
                              alt=""
                              width={80}
                              thumb
                              class="mul h-full w-full object-contain"
                            />
                          </span>
                          <span class="leading-tight">
                            <b>{row().brandName}</b>
                            <span class="block text-[14px] text-ink-muted">
                              {here() ? "Энэ бараа" : formText[row().form]}
                            </span>
                          </span>
                        </a>
                      </td>
                      <td>{row().potency ?? "–"}</td>
                      <td>
                        <b>{money(row().price)}</b>
                      </td>
                      <td>{amounts().perDay ? money(amounts().perDay ?? 0) : "–"}</td>
                      <td>{countText(row())}</td>
                      <td>{amounts().days ? `${amounts().days} хоног` : "–"}</td>
                    </tr>
                  );
                }}
              </For>
            </tbody>
          </table>
        </div>
        <Show when={props.collection}>
          {(slug) => (
            <a class="stitch mt-4 inline-block" href={`/c/${slug()}`}>
              Бүгдийг харах
            </a>
          )}
        </Show>
      </section>
    </Show>
  );
}

function InfoCard(props: { title: string; children: JSX.Element }) {
  return (
    <section class="patch p-5 text-[16px] leading-relaxed">
      <h2 class="mb-3 text-[19px] font-extrabold tracking-tight">{props.title}</h2>
      {props.children}
    </section>
  );
}

export function LabelFacts(props: { label: ProductLabel }) {
  return (
    <InfoCard title="Найрлага">
      <p class="text-ink-muted">Нэг удаагийн хэмжээ: {props.label.servingSize}</p>
      <Show when={props.label.facts.length > 0}>
        <table class="mt-2 w-full tabular-nums">
          <thead class="text-[14px] text-ink-muted">
            <tr>
              <th class="py-1 text-left font-medium">Шошгон дээрх нэр</th>
              <th class="py-1 text-right font-medium">Хэмжээ</th>
              <th class="py-1 pl-3 text-right font-medium">Өдрийн %</th>
            </tr>
          </thead>
          <tbody>
            <For each={props.label.facts} keyed={false}>
              {(fact) => (
                <tr class="border-t-2 border-dashed border-line">
                  <td class="py-2 pr-3">{fact().name}</td>
                  <td class="py-2 text-right font-bold">{fact().amount}</td>
                  <td class="py-2 pl-3 text-right text-ink-muted">{fact().dailyValue ?? "–"}</td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </Show>
      <Show when={props.label.otherIngredients.length > 0}>
        <p class="mt-3 text-[15px]">
          <b>Бусад орц:</b> {props.label.otherIngredients.join(", ")}
        </p>
      </Show>
    </InfoCard>
  );
}

export function LabelNotes(props: { label: ProductLabel }) {
  return (
    <InfoCard title="Харшил, хэрэглээ">
      <div class="space-y-3">
        <Show when={props.label.allergens.length > 0}>
          <p>
            <b>Харшил үүсгэж болох орц:</b> {labelWords(props.label.allergens)}
          </p>
        </Show>
        <Show when={props.label.freeOf.length > 0}>
          <p>
            <b>Агуулаагүй:</b> {labelWords(props.label.freeOf)}
          </p>
        </Show>
        <p>
          Жирэмсэн, хөхүүл, эсвэл эм ууж байгаа бол эмчээсээ асуугаарай. Хүүхдийн гар хүрэхгүй газар
          хадгална.
        </p>
        <Show when={props.label.suggestedUse ?? props.label.warnings}>
          <details>
            <summary>Шошгон дээрх англи бичвэр</summary>
            <div class="mt-2 space-y-2 text-[15px] text-ink-muted" lang="en">
              <p>{props.label.suggestedUse}</p>
              <p>{props.label.warnings}</p>
            </div>
          </details>
        </Show>
      </div>
    </InfoCard>
  );
}

export function Description(props: { text: string }) {
  return (
    <InfoCard title="Барааны тухай">
      <div class="space-y-3">
        <For each={props.text.split(/\n+/u)} keyed={false}>
          {(paragraph) => <p>{paragraph()}</p>}
        </For>
      </div>
    </InfoCard>
  );
}

export function Specs(props: { product: StoreProductDetail }) {
  const rows = () =>
    [
      ["Брэнд", props.product.brandName],
      ["Ангилал", props.product.categoryName],
      ["Хэлбэр", formText[props.product.form]],
      [
        "Нэг удаад",
        props.product.servingSize === null
          ? null
          : countText({ form: props.product.form, count: props.product.servingSize }),
      ],
      [
        "Өдөрт",
        props.product.dailyUnits === null
          ? null
          : countText({ form: props.product.form, count: props.product.dailyUnits }),
      ],
      ["Амт", props.product.flavor],
      ["Англи нэр", props.product.name],
      ["Бар код", props.product.gtin],
    ].flatMap(([label, value]) => (label && value ? [{ label, value }] : []));

  return (
    <InfoCard title="Үзүүлэлт">
      <dl>
        <For each={rows()} keyed={false}>
          {(row) => (
            <div class="flex justify-between gap-5 border-t-2 border-dashed border-line py-2 first:border-0">
              <dt class="flex-none text-ink-muted">{row().label}</dt>
              <dd class="text-right font-semibold">{row().value}</dd>
            </div>
          )}
        </For>
      </dl>
    </InfoCard>
  );
}
