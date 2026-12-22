import { priceFromAmazon, ProductForm } from "@amerik/contracts";
import type { CatalogOptions, NewProduct, ProductDraft, ProductId } from "@amerik/contracts";
import { useNavigate } from "@solidjs/router";
import * as Effect from "effect/Effect";
import { createSignal, createStore, For, Show, snapshot, untrack } from "solid-js";
import CaretRightIcon from "~icons/ph/caret-right-bold";
import CloseIcon from "~icons/ph/x-bold";

import {
  ApiClient,
  createWrite,
  digits,
  dollars,
  money,
  responsiveImageProps,
  thousands,
} from "@amerik/sdk";

import { Dock, Note, SaveButton } from "../../components/Ui";
import { formText } from "../../lib/words";
import { FactsTable } from "./ProductsView";

const optionalInt = (text: string) => (digits(text) === "" ? null : Number(digits(text)));

export const blank: ProductDraft = {
  brand: "",
  category: "vitamins",
  line: "",
  potency: null,
  count: 0,
  form: "capsule",
  flavor: null,
  base: null,
  name: "",
  nameMn: "",
  servingSize: null,
  servings: null,
  dailyUnits: null,
  description: "",
  images: [],
  asin: null,
  gtin: null,
  label: null,
  amazonUrl: null,
  amazonTitle: null,
  amazonCents: null,
  photoOnly: false,
  bannedWords: [],
  note: "",
};

const fieldLabel = "grid gap-1 px-4 py-2.5 text-[12.5px] font-semibold text-ink-3";

const fieldInput =
  "w-full bg-transparent text-[15px] font-medium text-ink outline-none placeholder:font-normal placeholder:text-ink-3";

export function DraftForm(props: {
  initial: ProductDraft;
  existing: ProductId | null;
  options: CatalogOptions;
}) {
  const navigate = useNavigate();
  const initial = untrack(() => props.initial);

  const [draft, setDraft] = createStore({
    ...initial,
    images: [...initial.images],
    price: initial.amazonCents === null ? 0 : priceFromAmazon(initial.amazonCents),
    stock: 0,
  });

  const { write, busy, failed } = createWrite();

  const identity = () =>
    [
      draft.brand,
      draft.line,
      draft.potency,
      draft.count,
      draft.form,
      draft.flavor,
      draft.base,
      draft.asin,
    ].join("|");

  const [verdict, setVerdict] = createSignal(
    untrack(() => (props.existing === null ? undefined : { id: props.existing, for: identity() })),
  );

  const duplicate = () => {
    const said = verdict();

    return said !== undefined && said.for === identity() ? said.id : null;
  };

  const missing = () =>
    draft.brand.trim() === ""
      ? "Брэнд"
      : draft.name.trim() === ""
        ? "Нэр"
        : draft.nameMn.trim() === ""
          ? "Монгол нэр"
          : draft.count <= 0
            ? "Ширхэг"
            : draft.price <= 0
              ? "Үнэ"
              : undefined;

  const buttonText = () => {
    const needed = missing();

    return duplicate() !== null
      ? "Дэлгүүрт аль хэдийн байна"
      : needed === undefined
        ? `Бараа нэмэх · ${money(draft.price)}`
        : `${needed} оруулна уу`;
  };

  const save = () => {
    const product: NewProduct = {
      brand: draft.brand.trim(),
      category: draft.category,
      line: (draft.line.trim() || draft.name).trim(),
      potency: draft.potency?.trim() || null,
      count: draft.count,
      form: draft.form,
      flavor: draft.flavor?.trim() || null,
      base: draft.base?.trim() || null,
      name: draft.name.trim(),
      nameMn: draft.nameMn.trim(),
      servingSize: draft.servingSize,
      servings: draft.servings,
      dailyUnits: draft.dailyUnits,
      description: draft.description.trim() || null,
      images: [...draft.images],
      asin: draft.asin,
      gtin: draft.gtin,
      label: snapshot(draft.label),
      price: draft.price,
      stock: draft.stock,
    };

    void write(
      ApiClient.use((api) => api.createProduct(product)).pipe(
        Effect.map((created) => ({ created, existing: null })),
        Effect.catchTag("DuplicateProduct", ({ productId }) =>
          Effect.succeed({ created: null, existing: productId }),
        ),
      ),
      (saved) =>
        saved.created === null
          ? setVerdict({ id: saved.existing, for: untrack(identity) })
          : navigate(`/products/${saved.created}`),
    );
  };

  const bind = <K extends keyof typeof draft>(
    key: K,
    parse: (text: string) => (typeof draft)[K],
  ) => ({
    value: draft[key] || "",
    onInput: (event: { currentTarget: { value: string } }) =>
      setDraft((next) => {
        next[key] = parse(event.currentTarget.value);
      }),
  });

  return (
    <div class="grid gap-4 pb-24">
      <Show when={duplicate()}>
        {(productId) => (
          <Note large>
            Энэ бараа дэлгүүрт аль хэдийн байна.{" "}
            <a href={`/products/${productId()}`} class="underline">
              Нээх
            </a>
          </Note>
        )}
      </Show>
      <Show
        when={[
          draft.photoOnly ? "Amazon-оос олдсонгүй, зөвхөн зургаас уншив." : "",
          draft.bannedWords.length > 0
            ? `Тайлбарт хориотой үг байна: ${draft.bannedWords.join(", ")}`
            : "",
          draft.note,
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {(note) => <Note>{note()}</Note>}
      </Show>

      <Show when={draft.images.length > 0}>
        <div class="scroll-x flex gap-2.5">
          <For each={draft.images}>
            {(src, index) => {
              const attrs = responsiveImageProps({
                src,
                width: 132,
                breakpoints: [132, 264],
                sizes: "132px",
              });

              return (
                <div class="card relative size-[132px] flex-none bg-white p-2.5">
                  <img
                    src={attrs.src}
                    srcset={attrs.srcset}
                    sizes={attrs.sizes}
                    alt=""
                    loading={attrs.loading}
                    decoding={attrs.decoding}
                    class="h-full w-full object-contain"
                  />
                  <button
                    type="button"
                    aria-label={`Зураг ${index() + 1} хасах`}
                    onClick={() =>
                      setDraft((next) => {
                        next.images.splice(index(), 1);
                      })
                    }
                    class="btn btn-icon btn-round absolute top-1.5 right-1.5 size-7 bg-surface/90 text-ink shadow"
                  >
                    <CloseIcon class="size-3.5" />
                  </button>
                </div>
              );
            }}
          </For>
        </div>
      </Show>

      <Show when={draft.amazonTitle}>
        {(title) => (
          <p class="px-1 text-[13px] text-ink-2">
            Amazon:{" "}
            <a href={draft.amazonUrl ?? undefined} class="text-ink underline">
              {title()}
            </a>
          </p>
        )}
      </Show>

      <section>
        <h2 class="label mb-1.5 px-1">Бараа</h2>
        <div class="card divide overflow-hidden">
          <label class={fieldLabel}>
            Брэнд
            <input list="brands" {...bind("brand", String)} class={fieldInput} />
            <datalist id="brands">
              <For each={props.options.brands}>{(brand) => <option value={brand} />}</For>
            </datalist>
          </label>
          <label class={fieldLabel}>
            Монгол нэр
            <textarea rows={2} {...bind("nameMn", String)} class={fieldInput} />
          </label>
          <label class={fieldLabel}>
            Нэр (англиар)
            <textarea rows={2} {...bind("name", String)} class={fieldInput} />
          </label>
          <div class="grid grid-cols-2 divide-x divide-line">
            <label class={fieldLabel}>
              Тун
              <input
                placeholder="1500 mcg"
                {...bind("potency", (text) => text || null)}
                class={fieldInput}
              />
            </label>
            <label class={fieldLabel}>
              Ширхэг
              <input
                inputmode="numeric"
                {...bind("count", (text) => Number(digits(text)))}
                class={fieldInput}
              />
            </label>
          </div>
        </div>
      </section>

      <section>
        <h2 class="label mb-1.5 px-1">Хэлбэр</h2>
        <div class="flex flex-wrap gap-1.5">
          <For each={ProductForm.literals}>
            {(value) => (
              <button
                type="button"
                aria-pressed={draft.form === value ? "true" : "false"}
                onClick={() =>
                  setDraft((next) => {
                    next.form = value;
                  })
                }
                class="chip"
              >
                {formText[value]}
              </button>
            )}
          </For>
        </div>
      </section>

      <section>
        <h2 class="label mb-1.5 px-1">Ангилал</h2>
        <div class="flex flex-wrap gap-1.5">
          <For each={props.options.categories}>
            {(category) => (
              <button
                type="button"
                aria-pressed={draft.category === category.slug ? "true" : "false"}
                onClick={() =>
                  setDraft((next) => {
                    next.category = category.slug;
                  })
                }
                class="chip"
              >
                {category.name}
              </button>
            )}
          </For>
        </div>
      </section>

      <section>
        <h2 class="label mb-1.5 px-1">Үнэ ба үлдэгдэл</h2>
        <div class="card grid grid-cols-2 divide-x divide-line overflow-hidden">
          <label class={fieldLabel}>
            Үнэ
            <input
              inputmode="numeric"
              placeholder="0₮"
              {...bind("price", (text) => Number(digits(text)))}
              value={draft.price === 0 ? "" : `${thousands(draft.price)}₮`}
              class={`${fieldInput} num font-bold`}
            />
          </label>
          <label class={fieldLabel}>
            Үлдэгдэл
            <input
              inputmode="numeric"
              placeholder="Тоолоогүй"
              {...bind("stock", (text) => Number(digits(text)))}
              class={`${fieldInput} num`}
            />
          </label>
        </div>
        <p class="mt-1.5 px-1 text-[12.5px] text-ink-3">
          <Show when={draft.amazonCents}>
            {(cents) => (
              <>
                Amazon {dollars(cents())}, тооцоолсон үнэ {money(priceFromAmazon(cents()))}.{" "}
              </>
            )}
          </Show>
          Үлдэгдэл хоосон бол тоолоогүй гэж нэмэгдэнэ.
        </p>
      </section>

      <section>
        <h2 class="label mb-1.5 px-1">Тайлбар</h2>
        <label class="card block p-4">
          <span class="sr-only">Тайлбар</span>
          <textarea
            {...bind("description", String)}
            class="min-h-[160px] w-full resize-y bg-transparent text-[14.5px] leading-relaxed outline-none"
          />
        </label>
      </section>

      <Show when={draft.label}>
        {(printed) => (
          <section>
            <h2 class="label mb-1.5 px-1">Найрлага</h2>
            <div class="card grid gap-3 p-4">
              <FactsTable label={printed()} />
              <Show when={printed().otherIngredients.join(", ")}>
                {(other) => <p class="text-[13px] text-ink-2">Бусад найрлага: {other()}</p>}
              </Show>
            </div>
          </section>
        )}
      </Show>

      <details class="group">
        <summary class="label flex cursor-pointer items-center gap-1 px-1">
          Бусад мэдээлэл
          <CaretRightIcon class="size-3.5 transition-transform group-open:rotate-90" />
        </summary>
        <div class="card divide mt-2 overflow-hidden">
          <label class={fieldLabel}>
            Шугам (англиар)
            <input {...bind("line", String)} class={fieldInput} />
          </label>
          <div class="grid grid-cols-2 divide-x divide-line">
            <label class={fieldLabel}>
              Амт
              <input {...bind("flavor", (text) => text || null)} class={fieldInput} />
            </label>
            <label class={fieldLabel}>
              Суурь тос
              <input
                placeholder="coconut oil"
                {...bind("base", (text) => text || null)}
                class={fieldInput}
              />
            </label>
          </div>
          <div class="grid grid-cols-3 divide-x divide-line">
            <label class={fieldLabel}>
              Нэг удаад
              <input inputmode="numeric" {...bind("servingSize", optionalInt)} class={fieldInput} />
            </label>
            <label class={fieldLabel}>
              Хэдэн удаа
              <input inputmode="numeric" {...bind("servings", optionalInt)} class={fieldInput} />
            </label>
            <label class={fieldLabel}>
              Өдөрт
              <input inputmode="numeric" {...bind("dailyUnits", optionalInt)} class={fieldInput} />
            </label>
          </div>
        </div>
      </details>

      <Dock>
        <SaveButton
          failed={failed()}
          disabled={busy() || missing() !== undefined || duplicate() !== null}
          onClick={() => save()}
        >
          {buttonText()}
        </SaveButton>
      </Dock>
    </div>
  );
}
