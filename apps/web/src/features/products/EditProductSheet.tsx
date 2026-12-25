import { ProductForm } from "@amerik/contracts";
import type {
  CatalogOptions,
  ProductDetail,
  ProductId,
  ProductRow,
  UpdateProduct,
} from "@amerik/contracts";
import { ApiClient, createWrite, responsiveImageProps } from "@amerik/sdk";
import type { Failure } from "@amerik/sdk";
import { ProductImage } from "@amerik/ui";
import { createSignal, createStore, For, Show, untrack } from "solid-js";
import ArrowLeftIcon from "~icons/ph/arrow-left-bold";
import ArrowRightIcon from "~icons/ph/arrow-right-bold";
import CameraIcon from "~icons/ph/camera";
import CloseIcon from "~icons/ph/x-bold";

import { Drawer, Failed, Field, SaveButton } from "../../components/Ui";
import { toJpeg } from "../../lib/jpeg";
import { formText } from "../../lib/words";

const parseImageLines = (raw: string): ReadonlyArray<string> =>
  raw
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

const moveItem = <T,>(items: ReadonlyArray<T>, from: number, to: number): ReadonlyArray<T> => {
  const next = [...items];
  const [moved] = next.splice(from, 1);

  return moved === undefined ? items : (next.splice(to, 0, moved), next);
};

const asText = (value: string | number | null) => String(value ?? "");

const toNull = (value: string) => value.trim() || null;

const toIntOrNull = (value: string) => {
  const parsed = Number(value.trim());

  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
};

type FormProps = {
  product: ProductDetail;
  options: CatalogOptions;
  allProducts: ReadonlyArray<ProductRow>;
  busy: boolean;
  failed: Failure | undefined;
  onSave: (input: UpdateProduct) => void;
};

export function EditProductSheet(props: FormProps & { open: boolean; onClose: () => void }) {
  return (
    <Drawer open={props.open} title="Бараа засах" side="right" onClose={props.onClose}>
      <Show when={props.open}>
        <EditProductForm {...props} />
      </Show>
    </Drawer>
  );
}

function EditProductForm(props: FormProps) {
  const initial = untrack(() => props.product);

  const [draft, setDraft] = createStore({
    name: initial.name,
    nameMn: initial.nameMn,
    brand: initial.brand,
    category: asText(initial.categorySlug),
    potency: asText(initial.potency),
    count: asText(initial.count),
    flavor: asText(initial.flavor),
    base: asText(initial.base),
    weightGrams: asText(initial.weightGrams),
    gtin: asText(initial.gtin),
    asin: asText(initial.asin),
    servingSize: asText(initial.servingSize),
    servings: asText(initial.servings),
    dailyUnits: asText(initial.dailyUnits),
    description: asText(initial.description),
  });

  const write = (key: keyof typeof draft) => (value: string) =>
    setDraft((next) => {
      next[key] = value;
    });

  const [form, setForm] = createSignal<ProductForm>(initial.form);
  const [images, setImages] = createSignal<ReadonlyArray<string>>([...initial.images]);
  const [rawUrls, setRawUrls] = createSignal(initial.images.join("\n"));
  const [uploadingBatch, setUploadingBatch] = createSignal(false);
  const [decodeFailed, setDecodeFailed] = createSignal<string | undefined>();
  const [active, setActive] = createSignal(initial.active);
  const [twinIds, setTwinIds] = createSignal<ReadonlyArray<ProductId>>(initial.twinProductIds);
  const upload = createWrite();

  const updateImages = (updater: (current: ReadonlyArray<string>) => ReadonlyArray<string>) => {
    setImages((current) => {
      const next = updater(current);
      setRawUrls(next.join("\n"));

      return next;
    });
  };

  const isUploading = () => uploadingBatch() || upload.busy();

  const uploadError = (): Failure | undefined => {
    const unreadable = decodeFailed();
    const rejected = upload.failed();

    return unreadable === undefined
      ? rejected
      : {
          text: rejected === undefined ? unreadable : `${unreadable} · ${rejected.text}`,
          action: rejected?.action ?? "none",
        };
  };

  const uploadSingleFile = async (file: File, unreadable: Array<string>) => {
    const data = await toJpeg(file).then(
      (encoded) => encoded,
      () => undefined,
    );

    return data === undefined
      ? void unreadable.push(file.name)
      : upload.write(
          ApiClient.use((api) => api.uploadProductImage({ data })),
          ({ url }) => {
            updateImages((current) => (current.includes(url) ? current : [...current, url]));
          },
        );
  };

  const uploadFiles = async (fileList: FileList | null) => {
    const files = fileList === null ? [] : Array.from(fileList);

    const runBatch = async () => {
      setUploadingBatch(true);
      setDecodeFailed(undefined);
      const unreadable: Array<string> = [];

      try {
        for (const file of files) {
          await uploadSingleFile(file, unreadable);
        }
      } finally {
        setUploadingBatch(false);
        setDecodeFailed(
          unreadable.length > 0 ? `Зураг уншиж чадсангүй: ${unreadable.join(", ")}` : undefined,
        );
      }
    };

    return files.length === 0 ? undefined : runBatch();
  };

  const toggleTwin = (id: ProductId) => {
    setTwinIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const twinCandidates = () => props.allProducts.filter((item) => item.id !== props.product.id);

  const canSave = () =>
    !props.busy &&
    !isUploading() &&
    [draft.name, draft.nameMn, draft.brand, draft.category].every((text) => text.trim() !== "") &&
    toIntOrNull(draft.count) !== null;

  const submit = () => {
    props.onSave({
      productId: props.product.id,
      name: draft.name.trim(),
      nameMn: draft.nameMn.trim(),
      brand: draft.brand.trim(),
      category: draft.category.trim(),
      potency: toNull(draft.potency),
      count: Number(draft.count),
      form: form(),
      flavor: toNull(draft.flavor),
      base: toNull(draft.base),
      description: toNull(draft.description),
      images: [...images()],
      weightGrams: toIntOrNull(draft.weightGrams),
      gtin: toNull(draft.gtin),
      asin: toNull(draft.asin),
      servingSize: toIntOrNull(draft.servingSize),
      servings: toIntOrNull(draft.servings),
      dailyUnits: toIntOrNull(draft.dailyUnits),
      active: active(),
      twinProductIds: [...twinIds()],
    });
  };

  return (
    <div class="grid gap-3 pb-4">
      <p class="text-[13px] text-ink-3">
        Үлдэгдэл эндээс өөрчлөгдөхгүй. Тоолох/Ирсэн цонх ашиглана.
      </p>

      <Field label="Монгол нэр" value={draft.nameMn} onInput={write("nameMn")} />
      <Field label="Англи нэр" value={draft.name} onInput={write("name")} />

      <div class="grid grid-cols-2 gap-2.5">
        <Field
          label="Брэнд"
          list={props.options.brands}
          value={draft.brand}
          onInput={write("brand")}
        />

        <label class="grid gap-1">
          <span class="label">Ангилал</span>
          <select
            class="input"
            value={draft.category}
            onChange={(event) => write("category")(event.currentTarget.value)}
          >
            <For each={props.options.categories} keyed={(item) => item.slug}>
              {(item) => <option value={item().slug}>{item().name}</option>}
            </For>
          </select>
        </label>
      </div>

      <div class="grid grid-cols-3 gap-2.5">
        <Field label="Ширхэг" numeric value={draft.count} onInput={write("count")} />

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

        <Field label="Жин (г)" numeric value={draft.weightGrams} onInput={write("weightGrams")} />
      </div>

      <div class="grid grid-cols-3 gap-2.5">
        <Field label="Тун" value={draft.potency} onInput={write("potency")} />
        <Field label="Амт" value={draft.flavor} onInput={write("flavor")} />
        <Field label="Суурь тос" value={draft.base} onInput={write("base")} />
      </div>

      <div class="grid grid-cols-2 gap-2.5">
        <Field label="GTIN / Бар код" num value={draft.gtin} onInput={write("gtin")} />
        <Field label="ASIN" num value={draft.asin} onInput={write("asin")} />
      </div>

      <div class="grid grid-cols-3 gap-2.5">
        <Field
          label="1 удаагийн"
          numeric
          value={draft.servingSize}
          onInput={write("servingSize")}
        />
        <Field label="Хэдэн удаа" numeric value={draft.servings} onInput={write("servings")} />
        <Field label="Өдөрт" numeric value={draft.dailyUnits} onInput={write("dailyUnits")} />
      </div>

      <label class="grid gap-1">
        <span class="label">Тайлбар</span>
        <textarea
          class="input min-h-[88px] py-2"
          value={draft.description}
          onInput={(event) => write("description")(event.currentTarget.value)}
        />
      </label>

      <div class="grid gap-2">
        <div class="flex items-center justify-between gap-2">
          <span class="label">Зургууд ({images().length})</span>
          <label
            aria-disabled={isUploading() ? "true" : undefined}
            class={[
              "btn h-8 px-3 text-[13px]",
              isUploading() ? "pointer-events-none opacity-60" : "cursor-pointer",
            ]}
          >
            <CameraIcon class="size-4" />
            <span>{isUploading() ? "Оруулж байна…" : "+ Зураг нэмэх"}</span>
            <input
              type="file"
              accept="image/*"
              multiple
              disabled={isUploading()}
              onChange={(event) => {
                void uploadFiles(event.currentTarget.files);
                event.currentTarget.value = "";
              }}
              class="sr-only"
            />
          </label>
        </div>

        <Failed failure={uploadError()} />

        <Show
          when={images().length > 0}
          fallback={
            <div class="card px-3.5 py-4 text-center text-[13px] text-ink-3">
              Зураг алга. Дээрх товчоор зураг оруулна уу.
            </div>
          }
        >
          <div class="grid grid-cols-3 gap-2">
            <For each={images()} keyed={false}>
              {(src, index) => {
                const attrs = () =>
                  responsiveImageProps({
                    src: src(),
                    width: 120,
                    breakpoints: [120, 240],
                    sizes: "120px",
                  });

                return (
                  <div class="card relative flex flex-col gap-1.5 bg-white p-2">
                    <div class="relative aspect-square w-full">
                      <ProductImage {...attrs()} alt={`Зураг ${index + 1}`} class="h-full w-full" />
                      <Show when={index === 0}>
                        <span class="absolute top-0 left-0 rounded bg-ink px-1.5 py-0.5 text-[10px] font-semibold text-surface">
                          Үндсэн
                        </span>
                      </Show>
                    </div>
                    <div class="flex items-center justify-between gap-1">
                      <button
                        type="button"
                        aria-label={`Зураг ${index + 1} урагшлуулах`}
                        disabled={index === 0}
                        onClick={() =>
                          updateImages((current) => moveItem(current, index, index - 1))
                        }
                        class="btn btn-icon size-7 disabled:opacity-35"
                      >
                        <ArrowLeftIcon class="size-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Зураг ${index + 1} хойшлуулах`}
                        disabled={index === images().length - 1}
                        onClick={() =>
                          updateImages((current) => moveItem(current, index, index + 1))
                        }
                        class="btn btn-icon size-7 disabled:opacity-35"
                      >
                        <ArrowRightIcon class="size-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Зураг ${index + 1} устгах`}
                        onClick={() =>
                          updateImages((current) =>
                            current.filter((_, itemIdx) => itemIdx !== index),
                          )
                        }
                        class="btn btn-icon size-7 text-danger"
                      >
                        <CloseIcon class="size-3.5" />
                      </button>
                    </div>
                  </div>
                );
              }}
            </For>
          </div>
        </Show>

        <details class="text-[12.5px] text-ink-3">
          <summary class="cursor-pointer select-none py-1 font-medium text-ink-2">
            URL-ээр засах
          </summary>
          <textarea
            class="input num mt-1.5 min-h-[72px] py-2 text-[12.5px]"
            value={rawUrls()}
            onInput={(event) => {
              const nextRaw = event.currentTarget.value;
              setRawUrls(nextRaw);
              setImages(parseImageLines(nextRaw));
            }}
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
