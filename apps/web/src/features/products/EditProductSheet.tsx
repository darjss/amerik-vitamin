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
import { createSignal, For, Show, untrack } from "solid-js";
import ArrowLeftIcon from "~icons/ph/arrow-left-bold";
import ArrowRightIcon from "~icons/ph/arrow-right-bold";
import CameraIcon from "~icons/ph/camera";
import CloseIcon from "~icons/ph/x-bold";

import { Drawer, Failed, SaveButton } from "../../components/Ui";
import { formText } from "../../lib/words";

const fileToJpegBase64 = (file: File): Promise<string | undefined> =>
  createImageBitmap(file)
    .then((bitmap) => {
      const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const ctx = canvas.getContext("2d");

      const encoded =
        ctx === null
          ? undefined
          : (() => {
              ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
              const dataUrl = canvas.toDataURL("image/jpeg", 0.85);

              return dataUrl.slice(dataUrl.indexOf(",") + 1);
            })();

      bitmap.close();

      return encoded;
    })
    .then(
      (encoded) => encoded,
      () => undefined,
    );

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

const toNull = (value: string) => {
  const trimmed = value.trim();

  return trimmed.length === 0 ? null : trimmed;
};

const toIntOrNull = (value: string) => {
  const trimmed = value.trim();
  const parsed = Number(trimmed);

  return trimmed.length > 0 && Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
};

export function EditProductSheet(props: {
  open: boolean;
  product: ProductDetail;
  options: CatalogOptions;
  allProducts: ReadonlyArray<ProductRow>;
  busy: boolean;
  failed: Failure | undefined;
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
  failed: Failure | undefined;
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
    const data = await fileToJpegBase64(file);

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

  const parsedCount = () => Number(count().trim());

  const canSave = () =>
    !props.busy &&
    !isUploading() &&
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
                      <ProductImage
                        src={attrs().src}
                        srcset={attrs().srcset}
                        sizes={attrs().sizes}
                        alt={`Зураг ${index + 1}`}
                        width={120}
                        height={120}
                        loading="lazy"
                        class="h-full w-full"
                      />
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
