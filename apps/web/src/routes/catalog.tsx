import type { BrandRow, CategoryRow } from "@amerik/contracts";
import { ApiClient, runEffect } from "@amerik/sdk";
import type { Failure } from "@amerik/sdk";
import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, Errored, Loading, Show, untrack } from "solid-js";
import PencilIcon from "~icons/ph/pencil-simple";
import PlusIcon from "~icons/ph/plus-bold";

import { PageHead, useIsOwner } from "../components/Shell";
import { Drawer, Field, Loaded, RowsOrEmpty, SaveButton } from "../components/Ui";
import { createApiWrite } from "../lib/writes";

export default function CatalogPage() {
  const isOwner = useIsOwner();
  const [tab, setTab] = createSignal<"brands" | "categories">("brands");
  const [editingBrand, setEditingBrand] = createSignal<BrandRow | "new">();
  const [editingCategory, setEditingCategory] = createSignal<CategoryRow | "new">();

  const brands = createMemo(() => runEffect(ApiClient.use((api) => api.listBrands())));
  const categories = createMemo(() => runEffect(ApiClient.use((api) => api.listCategories())));
  const brandWrite = createApiWrite({ source: brands });
  const categoryWrite = createApiWrite({ source: categories });

  const editBrand = (brand: BrandRow | "new") => {
    brandWrite.setFailed(undefined);
    setEditingBrand(brand);
  };

  const editCategory = (category: CategoryRow | "new") => {
    categoryWrite.setFailed(undefined);
    setEditingCategory(category);
  };

  return (
    <div>
      <PageHead
        title="Брэнд · Ангилал"
        action={
          <Show when={isOwner()}>
            <button
              type="button"
              class="btn btn-primary btn-sm"
              onClick={() => (tab() === "brands" ? editBrand("new") : editCategory("new"))}
            >
              <PlusIcon class="size-4" />
              Шинэ
            </button>
          </Show>
        }
      >
        <div class="stabs mt-2 lg:mt-4" role="tablist" aria-label="Каталогийн ангилал">
          <CountedTab
            label="Брэндүүд"
            count={brands().length}
            current={tab() === "brands"}
            onSelect={() => setTab("brands")}
          />
          <CountedTab
            label="Ангилалууд"
            count={categories().length}
            current={tab() === "categories"}
            onSelect={() => setTab("categories")}
          />
        </div>
      </PageHead>

      <Loaded class="lg:max-w-[760px]">
        <Show
          when={tab() === "brands"}
          fallback={
            <RowsOrEmpty items={categories()} keyOf={(item) => item.id} empty="Ангилал алга">
              {(category) => (
                <EntryRow entry={category()} onEdit={() => editCategory(category())}>
                  <span class="num w-7 text-[13.5px] font-semibold text-ink-3">
                    {category().position}
                  </span>
                </EntryRow>
              )}
            </RowsOrEmpty>
          }
        >
          <RowsOrEmpty items={brands()} keyOf={(item) => item.id} empty="Брэнд алга">
            {(brand) => <EntryRow entry={brand()} onEdit={() => editBrand(brand())} />}
          </RowsOrEmpty>
        </Show>
      </Loaded>

      <EntrySheet
        editing={editingBrand()}
        newTitle="Шинэ брэнд"
        editTitle="Брэнд засах"
        detailLabel="Лого URL"
        detailOf={(brand) => brand?.logo ?? ""}
        busy={brandWrite.busy()}
        failed={brandWrite.failed()}
        onClose={() => setEditingBrand(undefined)}
        onSave={(id, names, logo) =>
          brandWrite.send(
            (api) => api.saveBrand({ id, ...names, logo: logo || null }),
            () => setEditingBrand(undefined),
          )
        }
      />
      <EntrySheet
        editing={editingCategory()}
        newTitle="Шинэ ангилал"
        editTitle="Ангилал засах"
        detailLabel="Дараалал"
        detailNumeric
        detailOf={(category) => String(category?.position ?? 0)}
        busy={categoryWrite.busy()}
        failed={categoryWrite.failed()}
        onClose={() => setEditingCategory(undefined)}
        onSave={(id, names, position) =>
          categoryWrite.send(
            (api) => api.saveCategory({ id, ...names, position: Number(position) }),
            () => setEditingCategory(undefined),
          )
        }
      />
    </div>
  );
}

function CountedTab(props: {
  label: string;
  count: number;
  current: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={props.current ? "true" : "false"}
      onClick={() => props.onSelect()}
    >
      {props.label}
      <Errored fallback={null}>
        <Loading fallback={null}>
          <span class="n">{props.count}</span>
        </Loading>
      </Errored>
    </button>
  );
}

function EntryRow(props: {
  entry: BrandRow | CategoryRow;
  onEdit: () => void;
  children?: JSX.Element;
}) {
  const isOwner = useIsOwner();

  return (
    <button
      type="button"
      disabled={!isOwner()}
      onClick={() => props.onEdit()}
      class="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-sunk/40 disabled:cursor-default disabled:hover:bg-transparent"
    >
      {props.children}
      <div class="min-w-0 flex-1">
        <div class="text-[15px] font-semibold">{props.entry.name}</div>
        <div class="num text-[12.5px] text-ink-3">{props.entry.slug}</div>
      </div>
      <span class="num text-[13px] text-ink-3">{props.entry.productCount} бараа</span>
      <Show when={isOwner()}>
        <PencilIcon class="size-4 text-ink-3" />
      </Show>
    </button>
  );
}

type EntryFormProps<Entry extends BrandRow | CategoryRow> = {
  detailLabel: string;
  detailNumeric?: boolean;
  detailOf: (entry: Entry | undefined) => string;
  busy: boolean;
  failed: Failure | undefined;
  onSave: (
    id: Entry["id"] | undefined,
    names: { name: string; slug: string | undefined },
    detail: string,
  ) => void;
};

function EntrySheet<Entry extends BrandRow | CategoryRow>(
  props: EntryFormProps<Entry> & {
    editing: Entry | "new" | undefined;
    newTitle: string;
    editTitle: string;
    onClose: () => void;
  },
) {
  return (
    <Drawer
      open={props.editing !== undefined}
      title={props.editing === "new" ? props.newTitle : props.editTitle}
      onClose={props.onClose}
    >
      <Show when={props.editing} keyed>
        {(target) => <EntryForm {...props} entry={target === "new" ? undefined : target} />}
      </Show>
    </Drawer>
  );
}

function EntryForm<Entry extends BrandRow | CategoryRow>(
  props: EntryFormProps<Entry> & { entry: Entry | undefined },
) {
  const initial = untrack(() => props.entry);
  const [name, setName] = createSignal(initial?.name ?? "");
  const [slug, setSlug] = createSignal(initial?.slug ?? "");
  const [detail, setDetail] = createSignal(untrack(() => props.detailOf(initial)));

  const validDetail = () =>
    !props.detailNumeric || (Number.isSafeInteger(Number(detail())) && Number(detail()) >= 0);

  return (
    <div class="grid gap-3 pb-4">
      <Field label="Нэр" value={name()} onInput={setName} />
      <Field label="Slug (хоосон үлдээвэл автоматаар)" num value={slug()} onInput={setSlug} />
      <Field
        label={props.detailLabel}
        num
        numeric={props.detailNumeric}
        value={detail()}
        onInput={setDetail}
      />
      <div class="pt-2">
        <SaveButton
          failed={props.failed}
          disabled={props.busy || name().trim() === "" || !validDetail()}
          onClick={() =>
            props.onSave(
              initial?.id,
              { name: name().trim(), slug: slug().trim() || undefined },
              detail().trim(),
            )
          }
        >
          Хадгалах
        </SaveButton>
      </div>
    </div>
  );
}
