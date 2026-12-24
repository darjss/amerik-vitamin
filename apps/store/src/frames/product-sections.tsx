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
import {
  countText,
  formatCutoffTime,
  formText,
  isWritten,
  supply,
  writtenAmount,
} from "../lib/store-format";
import { StaticBottleImage } from "./frame-helpers";
import { TextLink } from "../ui/Button";
import { scrap } from "../ui/Form";
import { PhotoPatch } from "../ui/Photo";
import { Patch } from "../ui/Patch";
import { Heading } from "../ui/Text";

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
  words
    .flatMap((word) =>
      isWritten(word) ? [LABEL_WORDS.get(word.trim().toLowerCase()) ?? word] : [],
    )
    .join(", ");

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
    <dl class="grid grid-cols-2 gap-2.5">
      <For each={rows()} keyed={false}>
        {(row, index) => (
          <div class={["weave rounded-cloth px-4 py-3", scrap(index)]}>
            <dt class="text-sm text-ink-muted">{row().label}</dt>
            <dd class="text-lg leading-tight font-black tracking-tight">{row().value}</dd>
          </div>
        )}
      </For>
    </dl>
  );
}

export function DeliveryBox(props: { config: StoreConfigView }) {
  return (
    <Patch>
      <div class="space-y-2 text-base leading-snug">
        <p>
          <b>Хүргэлт {money(props.config.deliveryFee)}.</b> {formatCutoffTime(props.config)}-аас
          өмнө төлбөл өнөөдөр, дараа нь төлбөл маргааш гарна.
        </p>
        <p>
          <b>Орон нутаг руу</b> замын унаагаар явуулна.
        </p>
        <p>
          <b>Төлбөр:</b> дансаар шилжүүлэх эсвэл QPay.
        </p>
        <p>
          <TextLink href="/shipping">Хүргэлт</TextLink>{" "}
          <TextLink class="ml-3" href="/returns-refunds">
            Буцаалт
          </TextLink>
        </p>
      </div>
    </Patch>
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
        <Heading>Төстэй бараатай харьцуулах</Heading>
        <Patch pad="none" class="mt-4 overflow-x-auto">
          <table class="w-full min-w-140 text-base tabular-nums [&_:is(td,th)]:border-b-2 [&_:is(td,th)]:border-dashed [&_:is(td,th)]:border-line [&_:is(td,th)]:px-3 [&_:is(td,th)]:py-2.5 [&_:is(td,th)]:text-left">
            <thead>
              <tr class="text-sm text-ink-muted">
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
                    <tr class={{ "bg-butter-soft": here() }}>
                      <td>
                        <a href={`/p/${row().slug}`} class="flex items-center gap-3">
                          <PhotoPatch frame="thumb" class="h-14 w-12 flex-none">
                            <StaticBottleImage src={row().images[0]} alt="" width={80} thumb />
                          </PhotoPatch>
                          <span class="leading-tight">
                            <b>{row().brandName}</b>
                            <span class="block text-sm text-ink-muted">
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
        </Patch>
        <Show when={props.collection}>
          {(slug) => (
            <TextLink class="mt-4 inline-block" href={`/c/${slug()}`}>
              Бүгдийг харах
            </TextLink>
          )}
        </Show>
      </section>
    </Show>
  );
}

function InfoCard(props: { title: string; children: JSX.Element }) {
  return (
    <Patch>
      <Heading size="section" class="mb-3">
        {props.title}
      </Heading>
      <div class="text-md leading-relaxed">{props.children}</div>
    </Patch>
  );
}

export function LabelFacts(props: { label: ProductLabel }) {
  const hasDaily = () => props.label.facts.some((fact) => writtenAmount(fact.dailyValue));

  const others = () =>
    props.label.otherIngredients.filter((word) => isWritten(word) && !/^none$/iu.test(word));

  return (
    <InfoCard title="Найрлага">
      <Show when={isWritten(props.label.servingSize)}>
        <p class="text-ink-muted">Нэг удаагийн хэмжээ: {props.label.servingSize}</p>
      </Show>
      <Show when={props.label.facts.length > 0}>
        <table class="mt-2 w-full tabular-nums">
          <thead class="text-sm text-ink-muted">
            <tr>
              <th class="py-1 text-left font-medium">Шошгон дээрх нэр</th>
              <th class="py-1 text-right font-medium">Хэмжээ</th>
              <Show when={hasDaily()}>
                <th class="py-1 pl-3 text-right font-medium">Өдрийн %</th>
              </Show>
            </tr>
          </thead>
          <tbody>
            <For each={props.label.facts} keyed={false}>
              {(fact) => (
                <tr class="border-t-2 border-dashed border-line">
                  <td class="py-2 pr-3">{fact().name}</td>
                  <td class="py-2 text-right font-bold">{writtenAmount(fact().amount)}</td>
                  <Show when={hasDaily()}>
                    <td class="py-2 pl-3 text-right text-ink-muted">
                      {writtenAmount(fact().dailyValue) ?? "–"}
                    </td>
                  </Show>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </Show>
      <Show when={others().length > 0}>
        <p class="mt-3 text-base">
          <b>Бусад орц:</b> {others().join(", ")}
        </p>
      </Show>
    </InfoCard>
  );
}

export function LabelNotes(props: { label: ProductLabel }) {
  const english = () =>
    [props.label.suggestedUse, props.label.warnings].filter(
      (text): text is string => text !== null && isWritten(text),
    );

  return (
    <InfoCard title="Харшил, хэрэглээ">
      <div class="space-y-3">
        <Show when={labelWords(props.label.allergens)}>
          <p>
            <b>Харшил үүсгэж болох орц:</b> {labelWords(props.label.allergens)}
          </p>
        </Show>
        <Show when={labelWords(props.label.freeOf)}>
          <p>
            <b>Агуулаагүй:</b> {labelWords(props.label.freeOf)}
          </p>
        </Show>
        <p>
          Жирэмсэн, хөхүүл, эсвэл эм ууж байгаа бол эмчээсээ асуугаарай. Хүүхдийн гар хүрэхгүй газар
          хадгална.
        </p>
        <Show when={english().length > 0}>
          <details>
            <summary>Шошгон дээрх англи бичвэр</summary>
            <div class="mt-2 space-y-2 text-base text-ink-muted" lang="en">
              <For each={english()} keyed={false}>
                {(text) => <p>{text()}</p>}
              </For>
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
