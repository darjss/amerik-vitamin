import type { StoreProductCard } from "@amerik/contracts";
import { money } from "@amerik/sdk/format";
import { For, Show } from "solid-js";

import { siblingCollection } from "../lib/collections";
import { familyOf, ingredientOf } from "../lib/relatives";
import { formText, nameParts, strengthText, supply } from "../lib/store-format";
import { TextLink } from "../ui/Button";
import { Patch } from "../ui/Patch";
import { PhotoPatch } from "../ui/Photo";
import { Heading } from "../ui/Text";
import { StaticBottleImage } from "./frame-helpers";

const HOW_TO_READ = new Map([
  ["Vitamin D3 + K2", "Д аминдэмийн шинжилгээний хариу байвал эмчийн хэлсэн тунгаар аваарай."],
  [
    "Omega-3 Fish Oil",
    "Омега-3-ын хэмжээгээр нь эрэмбэлсэн. Гурван тоотой бол эхнийх нь тосны жин, дараагийн хоёр нь EPA, DHA.",
  ],
]);

function Relative(props: { product: StoreProductCard; row: StoreProductCard; twin: boolean }) {
  const amounts = () => supply(props.row);
  const title = () => nameParts(props.row);
  const form = () => formText[props.row.form];
  const countNamesForm = () => title().count.toLowerCase().includes(form().toLowerCase());
  const here = () => props.row.id === props.product.id;

  const heading = () =>
    props.row.potency && ingredientOf(props.row) === ingredientOf(props.product)
      ? strengthText(props.row.potency)
      : title().name;

  return (
    <a
      href={`/p/${props.row.slug}`}
      aria-current={here() ? "page" : undefined}
      class={["flex items-center gap-3.5 px-4 py-3", here() ? "bg-butter-soft" : ""]}
    >
      <PhotoPatch frame="thumb" class="h-20 w-16 flex-none">
        <StaticBottleImage src={props.row.images[0]} alt="" width={120} thumb />
      </PhotoPatch>
      <span class="min-w-0 flex-1">
        <b class="block text-md font-black leading-tight tracking-tight">{heading()}</b>
        <span class="block text-sm leading-snug text-ink-muted">
          {[
            props.row.brandName,
            title().count,
            countNamesForm() ? "" : form(),
            props.twin ? title().variant : "",
          ]
            .filter(Boolean)
            .join(", ")}
        </span>
        <Show when={here()}>
          <span class="mt-1 block text-sm font-bold text-accent">Энэ бараа</span>
        </Show>
      </span>
      <span class="flex-none text-right tabular-nums">
        <b class="block text-md font-black leading-tight tracking-tight">
          {money(props.row.price)}
        </b>
        <Show when={amounts().perDay}>
          {(perDay) => <span class="block text-sm">өдөрт {money(perDay())}</span>}
        </Show>
        <Show when={amounts().days}>
          {(days) => <span class="block text-sm text-ink-muted">{days()} хоног</span>}
        </Show>
      </span>
    </a>
  );
}

export function WhichOne(props: {
  product: StoreProductCard;
  rows: ReadonlyArray<StoreProductCard>;
}) {
  const twin = (row: StoreProductCard) =>
    props.rows.some(
      (other) =>
        other.id !== row.id &&
        other.brandId === row.brandId &&
        other.potency === row.potency &&
        other.count === row.count,
    );

  return (
    <Show when={props.rows.length > 1}>
      <section class="mt-14 max-w-3xl">
        <Heading>Аль нь танд тохирох вэ?</Heading>
        <Show when={HOW_TO_READ.get(familyOf(props.product))}>
          {(line) => <p class="mt-2 text-md leading-snug">{line()}</p>}
        </Show>
        <Patch pad="none" rows class="mt-4 overflow-hidden">
          <For each={props.rows} keyed={(row) => row.id}>
            {(row) => <Relative product={props.product} row={row()} twin={twin(row())} />}
          </For>
        </Patch>
        <Show when={siblingCollection(props.product)}>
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
