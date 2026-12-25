import { InvalidImage, ProductForm } from "@amerik/contracts";
import type {
  CatalogOptions,
  ProductDetail,
  ProductId,
  ProductRow,
  UpdateProduct,
} from "@amerik/contracts";
import { ApiClient, createWrite, responsiveImageProps } from "@amerik/sdk";
import { ProductImage } from "@amerik/ui";
import * as Effect from "effect/Effect";
import { createSignal, For, Show, untrack } from "solid-js";

import { Drawer, Failed, SaveButton } from "../../components/Ui";
import { fileToJpegBase64 } from "../../lib/image";
import { formText } from "../../lib/words";

const toNull = (value: string) => {
  const trimmed = value.trim();

  return trimmed.length === 0 ? null : trimmed;
};

const toIntOrNull = (value: string) => {
  const trimmed = value.trim();
  const parsed = Number(trimmed);

  return trimmed.length > 0 && Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
};

const parseImageLines = (value: string) =>
  value
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

const swapImages = (list: ReadonlyArray<string>, from: number, to: number) => {
  const next = [...list];
  const moved = next[from];
  const target = next[to];

  return moved === undefined || target === undefined
    ? next
    : ((next[from] = target), (next[to] = moved), next);
};

export function EditProductSheet(props: {
  open: boolean;
  product: ProductDetail;
  options: CatalogOptions;
  allProducts: ReadonlyArray<ProductRow>;
  busy: boolean;
  failed: string | undefined;
  onClose: () => void;
  onSave: (input: UpdateProduct) => void;
}) {
  return (
    <Drawer open={props.open} title="Бараа засах" side="right" onClose={props.onClose}>
      <Show when={props.open}>
        <EditProductForm
          product={props.product}
          options={props.options}
          allProducts={props.allProducts}
          busy={props.busy}
          failed={props.failed}
          onSave={props.onSave}
        />
      </Show>
    </Drawer>
  );
}

function EditProductForm(props: {
  product: ProductDetail;
  options: CatalogOptions;
  allProducts: ReadonlyArray<ProductRow>;
  busy: boolean;
  failed: string | undefined;
  onSave: (input: UpdateProduct) => void;
}) {
  const initial = untrack(() => props.product);
  const [name, setName] = createSignal(initial.name);
  const [nameMn, setNameMn] = createSignal(initial.nameMn);
  const [brand, setBrand] = createSignal(initial.brand);
  const [category, setCategory] = createSignal(initial.categorySlug);
  const [potency, setPotency] = createSignal(initial.potency ?? "");
  const [count, setCount] = createSignal(String(initial.count));
  const [form, setForm] = createSignal<ProductForm>(initial.form);
  const [flavor, setFlavor] = createSignal(initial.flavor ?? "");
  const [base, setBase] = createSignal(initial.base ?? "");

  const [weightGrams, setWeightGrams] = createSignal(
    initial.weightGrams === null ? "" : String(initial.weightGrams),
  );

  const [gtin, setGtin] = createSignal(initial.gtin ?? "");
  const [asin, setAsin] = createSignal(initial.asin ?? "");

  const [servingSize, setServingSize] = createSignal(
    initial.servingSize === null ? "" : String(initial.servingSize),
  );

  const [servings, setServings] = createSignal(
    initial.servings === null ? "" : String(initial.servings),
  );

  const [dailyUnits, setDailyUnits] = createSignal(
    initial.dailyUnits === null ? "" : String(initial.dailyUnits),
  );

  const [description, setDescription] = createSignal(initial.description ?? "");
  const [images, setImages] = createSignal<ReadonlyArray<string>>(initial.images);
  const [active, setActive] = createSignal(initial.active);
  const [twinIds, setTwinIds] = createSignal<ReadonlyArray<ProductId>>(initial.twinProductIds);
  const { write: uploadWrite, busy: uploading, failed: uploadFailed } = createWrite();

  const uploadFiles = (fileList: FileList | null) => {
    const files = fileList === null ? [] : Array.from(fileList);

    return files.length === 0
      ? undefined
      : uploadWrite(
          Effect.forEach(
            files,
            (file) =>
              Effect.tryPromise({
                try: () => fileToJpegBase64(file),
                catch: () => new InvalidImage({ reason: "unsupported_type" }),
              }).pipe(
                Effect.flatMap((data) => ApiClient.use((api) => api.uploadProductImage({ data }))),
                Effect.map((result) => result.url),
              ),
            { concurrency: 2 },
          ),
          (urls) => setImages((current) => [...current, ...urls]),
        );
  };

  const toggleTwin = (id: ProductId) => {
    setTwinIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const twinCandidates = () => props.allProducts.filter((item) => item.id !== props.product.id);

  const parsedCount = () => Number(count().trim());

  const canSave = () =>
    !props.busy &&
    !uploading() &&
    name().trim().length > 0 &&
    nameMn().trim().length > 0 &&
    brand().trim().length > 0 &&
    category().trim().length > 0 &&
    Number.isSafeInteger(parsedCount()) &&
    parsedCount() > 0;

  const submit = () => {
    props.onSave({
      productId: props.product.id,
      name: name().trim(),
      nameMn: nameMn().trim(),
      brand: brand().trim(),
      category: category().trim(),
      potency: toNull(potency()),
      count: parsedCount(),
      form: form(),
      flavor: toNull(flavor()),
      base: toNull(base()),
      description: toNull(description()),
      images: [...images()],
      weightGrams: toIntOrNull(weightGrams()),
      gtin: toNull(gtin()),
      asin: toNull(asin()),
      servingSize: toIntOrNull(servingSize()),
      servings: toIntOrNull(servings()),
      dailyUnits: toIntOrNull(dailyUnits()),
      active: active(),
      twinProductIds: [...twinIds()],
    });
  };

  return (
    <div class="grid gap-3 pb-4">
      <p class="text-[13px] text-ink-3">
        Үлдэгдэл эндээс өөрчлөгдөхгүй. Тоолох/Ирсэн цонх ашиглана.
      </p>

      <label class="grid gap-1">
        <span class="label">Монгол нэр</span>
        <input
          class="input"
          value={nameMn()}
          onInput={(event) => setNameMn(event.currentTarget.value)}
        />
      </label>

      <label class="grid gap-1">
        <span class="label">Англи нэр</span>
        <input
          class="input"
          value={name()}
          onInput={(event) => setName(event.currentTarget.value)}
        />
      </label>

      <div class="grid grid-cols-2 gap-2.5">
        <label class="grid gap-1">
          <span class="label">Брэнд</span>
          <input
            class="input"
            list="edit-brand-options"
            value={brand()}
            onInput={(event) => setBrand(event.currentTarget.value)}
          />
          <datalist id="edit-brand-options">
            <For each={props.options.brands} keyed={false}>
              {(item) => <option value={item()} />}
            </For>
          </datalist>
        </label>

        <label class="grid gap-1">
          <span class="label">Ангилал</span>
          <select
            class="input"
            value={category()}
            onChange={(event) => setCategory(event.currentTarget.value)}
          >
            <For each={props.options.categories} keyed={(item) => item.slug}>
              {(item) => <option value={item().slug}>{item().name}</option>}
            </For>
          </select>
        </label>
      </div>

      <div class="grid grid-cols-3 gap-2.5">
        <label class="grid gap-1">
          <span class="label">Ширхэг</span>
          <input
            class="input num"
            inputmode="numeric"
            value={count()}
            onInput={(event) => setCount(event.currentTarget.value)}
          />
        </label>

        <label class="grid gap-1">
          <span class="label">Хэлбэр</span>
          <select
            class="input"
            value={form()}
            onChange={(event) => {
              const found = ProductForm.literals.find((item) => item === event.currentTarget.value);

              return found === undefined ? undefined : setForm(found);
            }}
          >
            <For each={ProductForm.literals} keyed={false}>
              {(item) => <option value={item()}>{formText[item()]}</option>}
            </For>
          </select>
        </label>

        <label class="grid gap-1">
          <span class="label">Жин (г)</span>
          <input
            class="input num"
            inputmode="numeric"
            value={weightGrams()}
            onInput={(event) => setWeightGrams(event.currentTarget.value)}
          />
        </label>
      </div>

      <div class="grid grid-cols-3 gap-2.5">
        <label class="grid gap-1">
          <span class="label">Тун</span>
          <input
            class="input"
            value={potency()}
            onInput={(event) => setPotency(event.currentTarget.value)}
          />
        </label>
        <label class="grid gap-1">
          <span class="label">Амт</span>
          <input
            class="input"
            value={flavor()}
            onInput={(event) => setFlavor(event.currentTarget.value)}
          />
        </label>
        <label class="grid gap-1">
          <span class="label">Суурь тос</span>
          <input
            class="input"
            value={base()}
            onInput={(event) => setBase(event.currentTarget.value)}
          />
        </label>
      </div>

      <div class="grid grid-cols-2 gap-2.5">
        <label class="grid gap-1">
          <span class="label">GTIN / Бар код</span>
          <input
            class="input num"
            value={gtin()}
            onInput={(event) => setGtin(event.currentTarget.value)}
          />
        </label>
        <label class="grid gap-1">
          <span class="label">ASIN</span>
          <input
            class="input num"
            value={asin()}
            onInput={(event) => setAsin(event.currentTarget.value)}
          />
        </label>
      </div>

      <div class="grid grid-cols-3 gap-2.5">
        <label class="grid gap-1">
          <span class="label">1 удаагийн</span>
          <input
            class="input num"
            inputmode="numeric"
            value={servingSize()}
            onInput={(event) => setServingSize(event.currentTarget.value)}
          />
        </label>
        <label class="grid gap-1">
          <span class="label">Хэдэн удаа</span>
          <input
            class="input num"
            inputmode="numeric"
            value={servings()}
            onInput={(event) => setServings(event.currentTarget.value)}
          />
        </label>
        <label class="grid gap-1">
          <span class="label">Өдөрт</span>
          <input
            class="input num"
            inputmode="numeric"
            value={dailyUnits()}
            onInput={(event) => setDailyUnits(event.currentTarget.value)}
          />
        </label>
      </div>

      <label class="grid gap-1">
        <span class="label">Тайлбар</span>
        <textarea
          class="input min-h-[88px] py-2"
          value={description()}
          onInput={(event) => setDescription(event.currentTarget.value)}
        />
      </label>

      <div class="grid gap-2">
        <div class="flex items-center justify-between gap-2">
          <span class="label">Зургууд ({images().length})</span>
          <label class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[12.5px] font-semibold text-ink hover:border-ink/30">
            <span>{uploading() ? "Оруулж байна…" : "+ Зураг нэмэх"}</span>
            <input
              type="file"
              accept="image/*"
              multiple
              disabled={uploading()}
              onChange={(event) => {
                const input = event.currentTarget;
                void uploadFiles(input.files);
                input.value = "";
              }}
              class="sr-only"
            />
          </label>
        </div>

        <Failed text={uploadFailed()} />

        <Show
          when={images().length > 0}
          fallback={
            <div class="card px-3 py-4 text-center text-[13px] text-ink-3">Зураггүй байна</div>
          }
        >
          <div class="grid grid-cols-3 gap-2">
            <For each={images()}>
              {(src, index) => {
                const imgProps = () =>
                  responsiveImageProps({
                    src,
                    width: 96,
                    breakpoints: [96, 192],
                    sizes: "96px",
                  });

                return (
                  <div class="card relative flex flex-col gap-1.5 bg-white p-2">
                    <div class="relative aspect-square w-full overflow-hidden rounded-lg bg-surface">
                      <Show when={index() === 0}>
                        <span class="absolute top-1 left-1 rounded bg-ink px-1.5 py-0.5 text-[10px] font-semibold text-surface">
                          Үндсэн
                        </span>
                      </Show>
                      <button
                        type="button"
                        aria-label={`Зураг ${index() + 1} устгах`}
                        onClick={() =>
                          setImages((current) =>
                            current.filter((_, itemIndex) => itemIndex !== index()),
                          )
                        }
                        class="absolute top-1 right-1 grid size-6 place-items-center rounded-full bg-surface/90 text-[14px] leading-none font-bold text-ink shadow hover:bg-danger hover:text-white"
                      >
                        ×
                      </button>
                      <ProductImage
                        src={imgProps().src}
                        srcset={imgProps().srcset}
                        sizes={imgProps().sizes}
                        alt={`Барааны зураг ${index() + 1}`}
                        width={imgProps().width}
                        height={imgProps().height}
                        loading={imgProps().loading}
                        class="h-full w-full object-contain"
                      />
                    </div>
                    <div class="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        aria-label={`Зураг ${index() + 1} зүүн тийш зөөх`}
                        disabled={index() === 0}
                        onClick={() =>
                          setImages((current) => swapImages(current, index(), index() - 1))
                        }
                        class="rounded border border-line bg-canvas py-1 text-[12px] font-semibold text-ink disabled:opacity-35"
                      >
                        ←
                      </button>
                      <button
                        type="button"
                        aria-label={`Зураг ${index() + 1} баруун тийш зөөх`}
                        disabled={index() === images().length - 1}
                        onClick={() =>
                          setImages((current) => swapImages(current, index(), index() + 1))
                        }
                        class="rounded border border-line bg-canvas py-1 text-[12px] font-semibold text-ink disabled:opacity-35"
                      >
                        →
                      </button>
                    </div>
                  </div>
                );
              }}
            </For>
          </div>
        </Show>

        <details class="rounded-lg border border-line/70 px-3 py-2">
          <summary class="cursor-pointer text-[12.5px] font-medium text-ink-2">
            URL-ээр засах
          </summary>
          <textarea
            class="input num mt-2 min-h-[72px] py-2 text-[12.5px]"
            value={images().join("\n")}
            onInput={(event) => setImages(parseImageLines(event.currentTarget.value))}
          />
        </details>
      </div>

      <label class="card flex cursor-pointer items-center justify-between px-3.5 py-2.5">
        <span class="text-[14.5px] font-medium">Дэлгүүрт харагдах (идэвхтэй)</span>
        <input
          type="checkbox"
          class="size-4 accent-primary"
          checked={active()}
          onChange={(event) => setActive(event.currentTarget.checked)}
        />
      </label>

      <Show when={twinCandidates().length > 0}>
        <div class="grid gap-1">
          <span class="label">Төстэй / ихэр бараа ({twinIds().length})</span>
          <div class="card max-h-40 divide-y divide-line overflow-y-auto">
            <For each={twinCandidates()} keyed={(item) => item.id}>
              {(item) => (
                <label class="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-[13.5px]">
                  <input
                    type="checkbox"
                    class="size-4 accent-primary"
                    checked={twinIds().includes(item().id)}
                    onChange={() => toggleTwin(item().id)}
                  />
                  <span class="min-w-0 flex-1 truncate">
                    {item().brand} · {item().nameMn}
                  </span>
                </label>
              )}
            </For>
          </div>
        </div>
      </Show>

      <div class="pt-2">
        <SaveButton failed={props.failed} disabled={!canSave()} onClick={submit}>
          Хадгалах
        </SaveButton>
      </div>
    </div>
  );
}
