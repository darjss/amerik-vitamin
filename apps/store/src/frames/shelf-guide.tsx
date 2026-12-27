import type { StoreProductCard } from "@amerik/contracts";
import { money } from "@amerik/sdk/format";
import { For, Show } from "solid-js";

import { inCollection, RULED_SHELVES } from "../lib/collections";
import type { ShelfGuide } from "../lib/shelf-guides";
import { SHELF_GUIDES } from "../lib/shelf-guides";
import { countText, productStockState, supply } from "../lib/store-format";
import { TextLink } from "../ui/Button";
import { Patch } from "../ui/Patch";
import { Heading } from "../ui/Text";

export { SHELF_GUIDES };

const ROW = "flex items-center justify-between gap-3.5 px-4 py-3";

export function GuideTop(props: {
  guide: ShelfGuide;
  types: ReadonlyArray<{ readonly slug: string; readonly label: string }>;
  products: ReadonlyArray<StoreProductCard>;
}) {
  const rows = () =>
    props.types.map((type) => {
      const prices = props.products
        .filter(
          (product) =>
            productStockState(product.stock) !== "out" && inCollection(product, type.slug),
        )
        .map((product) => product.price);

      return {
        slug: type.slug,
        label: type.label,
        line: RULED_SHELVES.get(type.slug)?.line,
        count: prices.length,
        price: Math.min(...prices),
      };
    });

  return (
    <section class="mt-4 max-w-3xl">
      <Heading size="section">{props.guide.question}</Heading>
      <p class="mt-1 text-md leading-snug">{props.guide.answer}</p>
      <Patch pad="none" rows class="mt-3 overflow-hidden">
        <For each={rows()} keyed={(row) => row.slug}>
          {(row) => (
            <a href={`/c/${row().slug}`} class={ROW}>
              <span class="min-w-0">
                <b class="block text-md font-black leading-tight tracking-tight">{row().label}</b>
                <Show when={row().line}>
                  {(line) => (
                    <span class="block text-sm leading-snug text-ink-muted">{line()}</span>
                  )}
                </Show>
              </span>
              <Show
                when={row().count > 0}
                fallback={<span class="flex-none text-sm text-ink-muted">Дууссан</span>}
              >
                <span class="flex-none text-right text-sm tabular-nums">
                  <b class="block">
                    {money(row().price)}
                    {row().count > 1 ? "-өөс" : ""}
                  </b>
                  <span class="block text-ink-muted">{row().count} бараа</span>
                </span>
              </Show>
            </a>
          )}
        </For>
      </Patch>
    </section>
  );
}

function Measured(props: {
  measured: NonNullable<ShelfGuide["measured"]>;
  products: ReadonlyArray<StoreProductCard>;
}) {
  const rows = () =>
    props.products
      .flatMap((product) => {
        const perServing = props.measured.perServing.get(product.slug);
        const { days, perDay } = supply(product);
        const { servingSize, dailyUnits } = product;

        return perServing &&
          productStockState(product.stock) !== "out" &&
          days &&
          perDay &&
          servingSize &&
          dailyUnits
          ? [
              {
                product,
                days,
                units: countText({ form: product.form, count: dailyUnits }),
                amount: Math.round((perServing * dailyUnits) / servingSize),
                per100: Math.round((perDay * 100 * servingSize) / (perServing * dailyUnits)),
              },
            ]
          : [];
      })
      .toSorted((a, b) => a.per100 - b.per100);

  return (
    <Show when={rows().length > 1}>
      <section>
        <Heading>{props.measured.title}</Heading>
        <p class="mt-2 text-md leading-snug">{props.measured.note}</p>
        <Patch pad="none" rows class="mt-4 overflow-hidden">
          <For each={rows()} keyed={(row) => row.product.id}>
            {(row) => (
              <a href={`/p/${row().product.slug}`} class={ROW}>
                <span class="min-w-0">
                  <span class="block text-sm font-semibold text-ink-muted">
                    {row().product.brandName}
                  </span>
                  <b class="block text-md font-black leading-tight tracking-tight">
                    {row().product.nameMn}
                  </b>
                  <span class="block text-sm leading-snug text-ink-muted">
                    Өдөрт {row().units}: {row().amount.toLocaleString("en-US")} мг{" "}
                    {props.measured.name}, {row().days} хоног
                  </span>
                </span>
                <span class="flex-none text-right text-sm tabular-nums">
                  <b class="block text-md font-black leading-tight tracking-tight">
                    {money(row().per100)}
                  </b>
                  <span class="block">100 мг нь</span>
                </span>
              </a>
            )}
          </For>
        </Patch>
      </section>
    </Show>
  );
}

function Prose(props: { line: ShelfGuide["sections"][number]["lines"][number] }) {
  return (
    <p>
      <Show when={props.line.lead}>{(lead) => <b>{lead()} </b>}</Show>
      {props.line.text}
      <Show when={props.line.source}>
        {(source) => (
          <>
            {" "}
            <TextLink href={source().href}>{source().label}</TextLink>
          </>
        )}
      </Show>
    </p>
  );
}

export function GuideText(props: { guide: ShelfGuide; products: ReadonlyArray<StoreProductCard> }) {
  return (
    <div class="mt-14 max-w-3xl space-y-5">
      <Show when={props.guide.measured}>
        {(measured) => <Measured measured={measured()} products={props.products} />}
      </Show>
      <For each={props.guide.sections} keyed={false}>
        {(section) => (
          <Patch>
            <Heading size="section" class="mb-3">
              {section().title}
            </Heading>
            <div class="space-y-3 text-md leading-relaxed">
              <For each={section().lines} keyed={false}>
                {(line) => <Prose line={line()} />}
              </For>
            </div>
          </Patch>
        )}
      </For>
      <Patch>
        <Heading size="section" class="mb-3">
          Түгээмэл асуулт
        </Heading>
        <div class="space-y-3 text-md leading-relaxed">
          <For each={props.guide.questions} keyed={false}>
            {(entry) => (
              <details>
                <summary class="font-semibold">{entry().question}</summary>
                <div class="mt-2">
                  <Prose line={entry().answer} />
                </div>
              </details>
            )}
          </For>
        </div>
      </Patch>
    </div>
  );
}
