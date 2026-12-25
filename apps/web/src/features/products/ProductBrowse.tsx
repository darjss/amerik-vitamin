import { cx } from "@amerik/ui";
import type { CatalogOptions } from "@amerik/contracts";
import { createSignal, Errored, For, Loading, onCleanup, onSettled, Show } from "solid-js";
import SearchIcon from "~icons/ph/magnifying-glass";

export const PRODUCTS_PER_LOAD = 30;

const TYPING_PAUSE_MS = 200;

export function ProductSearch(props: { query: string; onQuery: (query: string) => void }) {
  const [typed, setTyped] = createSignal<string>();
  let pause: ReturnType<typeof setTimeout> | undefined;

  onCleanup(() => clearTimeout(pause));

  const type = (text: string) => {
    setTyped(text);
    clearTimeout(pause);
    pause = setTimeout(() => props.onQuery(text), TYPING_PAUSE_MS);
  };

  return (
    <label class="field">
      <SearchIcon class="size-4 flex-none text-ink-3" />
      <input
        type="search"
        placeholder="Нэр эсвэл брэнд хайх…"
        value={typed() ?? props.query}
        onInput={(event) => type(event.currentTarget.value)}
        onBlur={() => setTyped(undefined)}
      />
    </label>
  );
}

function Choice(props: {
  label: string;
  value: string | undefined;
  options: ReadonlyArray<{ readonly value: string; readonly label: string }>;
  onChange: (value: string | undefined) => void;
}) {
  return (
    <select
      aria-label={props.label}
      class={cx(
        "select min-w-0 flex-1 text-[14px]",
        props.value !== undefined && "border-accent font-semibold",
      )}
      onChange={(event) => props.onChange(event.currentTarget.value || undefined)}
    >
      <option value="" selected={props.value === undefined}>
        {props.label}
      </option>
      <For each={props.options}>
        {(option) => (
          <option value={option.value} selected={props.value === option.value}>
            {option.label}
          </option>
        )}
      </For>
    </select>
  );
}

const sorts = [
  { value: "name", label: "Нэрээр" },
  { value: "sold", label: "Их зарагдсан" },
  { value: "stock", label: "Үлдэгдэл багаас" },
  { value: "cheap", label: "Хямд нь эхэндээ" },
  { value: "expensive", label: "Үнэтэй нь эхэндээ" },
];

export function ProductFilters(props: {
  options: CatalogOptions;
  brand: string | undefined;
  category: string | undefined;
  sort?: string;
  onBrand: (brand: string | undefined) => void;
  onCategory: (category: string | undefined) => void;
  onSort?: (sort: string | undefined) => void;
}) {
  return (
    <div class="flex gap-1.5">
      <Errored fallback={null}>
        <Loading
          fallback={
            <>
              <div class="skeleton h-11 flex-1 rounded-[var(--radius)]" />
              <div class="skeleton h-11 flex-1 rounded-[var(--radius)]" />
            </>
          }
        >
          <Choice
            label="Ангилал"
            value={props.category}
            options={props.options.categories.map(({ slug, name }) => ({
              value: slug,
              label: name,
            }))}
            onChange={props.onCategory}
          />
          <Choice
            label="Брэнд"
            value={props.brand}
            options={props.options.brands.map((brand) => ({ value: brand, label: brand }))}
            onChange={props.onBrand}
          />
        </Loading>
      </Errored>
      <Show when={props.onSort}>
        {(onSort) => (
          <Choice
            label="Эрэмбэ"
            value={props.sort}
            options={sorts}
            onChange={(sort) => onSort()(sort)}
          />
        )}
      </Show>
    </div>
  );
}

export function LoadMore(props: { shown: number; total: number; onMore: (limit: number) => void }) {
  return (
    <Show when={props.shown < props.total && props.shown} keyed>
      {(shown) => <EndOfList onReached={() => props.onMore(shown)} />}
    </Show>
  );
}

function EndOfList(props: { onReached: () => void }) {
  let edge: HTMLElement | undefined;

  onSettled(() => {
    const observer = new IntersectionObserver((entries) =>
      entries.some((entry) => entry.isIntersecting) ? props.onReached() : undefined,
    );

    const _watched = edge === undefined ? undefined : observer.observe(edge);

    return () => observer.disconnect();
  });

  return (
    <div class="relative py-6 text-center text-[13.5px] text-ink-3" role="status">
      <span
        ref={(element) => {
          edge = element;
        }}
        class="pointer-events-none absolute inset-x-0 -top-[700px] bottom-0"
      />
      Ачаалж байна…
    </div>
  );
}
