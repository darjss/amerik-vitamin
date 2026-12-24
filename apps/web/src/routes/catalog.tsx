import type { BrandRow, CategoryRow } from "@amerik/contracts";
import { ApiClient, createWrite, runEffect } from "@amerik/sdk";
import type { Failure } from "@amerik/sdk";
import { createMemo, createSignal, Errored, For, Loading, Show, untrack } from "solid-js";
import PencilIcon from "~icons/ph/pencil-simple";
import PlusIcon from "~icons/ph/plus-bold";

import { PageHead, useIsOwner } from "../components/Shell";
import { ListSkeleton } from "../components/Skeletons";
import { Drawer, EmptyState, Problem, SaveButton } from "../components/Ui";

type Tab = "brands" | "categories";

export default function CatalogPage() {
  const isOwner = useIsOwner();
  const [tab, setTab] = createSignal<Tab>("brands");
  const [editingBrand, setEditingBrand] = createSignal<BrandRow | "new">();
  const [editingCategory, setEditingCategory] = createSignal<CategoryRow | "new">();

  const brands = createMemo(() => runEffect(ApiClient.use((api) => api.listBrands())));
  const categories = createMemo(() => runEffect(ApiClient.use((api) => api.listCategories())));
  const brandWrite = createWrite({ source: brands });
  const categoryWrite = createWrite({ source: categories });

  return (
    <div>
      <PageHead
        title="Брэнд · Ангилал"
        action={
          <Show when={isOwner()}>
            <button
              type="button"
              class="btn btn-primary btn-sm"
              onClick={() => {
                brandWrite.setFailed(undefined);
                categoryWrite.setFailed(undefined);
                const _ = tab() === "brands" ? setEditingBrand("new") : setEditingCategory("new");
              }}
            >
              <PlusIcon class="size-4" />
              Шинэ
            </button>
          </Show>
        }
      >
        <div class="stabs mt-2 lg:mt-4" role="tablist" aria-label="Каталогийн ангилал">
          <button
            type="button"
            role="tab"
            aria-selected={tab() === "brands" ? "true" : "false"}
            onClick={() => setTab("brands")}
          >
            Брэндүүд
            <Loading fallback={null}>
              <span class="n">{brands().length}</span>
            </Loading>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab() === "categories" ? "true" : "false"}
            onClick={() => setTab("categories")}
          >
            Ангилалууд
            <Loading fallback={null}>
              <span class="n">{categories().length}</span>
            </Loading>
          </button>
        </div>
      </PageHead>

      <Errored fallback={(error) => <Problem error={error()} />}>
        <Loading fallback={<ListSkeleton />}>
          <div class="enter lg:max-w-[760px]">
            <Show
              when={tab() === "brands"}
              fallback={
                <Show
                  when={categories().length > 0}
                  fallback={
                    <div class="card">
                      <EmptyState title="Ангилал алга" />
                    </div>
                  }
                >
                  <div class="card divide overflow-hidden">
                    <For each={categories()} keyed={(item) => item.id}>
                      {(category) => (
                        <button
                          type="button"
                          disabled={!isOwner()}
                          onClick={() => {
                            categoryWrite.setFailed(undefined);
                            setEditingCategory(category());
                          }}
                          class="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-sunk/40 disabled:cursor-default disabled:hover:bg-transparent"
                        >
                          <span class="num w-7 text-[13.5px] font-semibold text-ink-3">
                            {category().position}
                          </span>
                          <div class="min-w-0 flex-1">
                            <div class="text-[15px] font-semibold">{category().name}</div>
                            <div class="num text-[12.5px] text-ink-3">{category().slug}</div>
                          </div>
                          <span class="num text-[13px] text-ink-3">
                            {category().productCount} бараа
                          </span>
                          <Show when={isOwner()}>
                            <PencilIcon class="size-4 text-ink-3" />
                          </Show>
                        </button>
                      )}
                    </For>
                  </div>
                </Show>
              }
            >
              <Show
                when={brands().length > 0}
                fallback={
                  <div class="card">
                    <EmptyState title="Брэнд алга" />
                  </div>
                }
              >
                <div class="card divide overflow-hidden">
                  <For each={brands()} keyed={(item) => item.id}>
                    {(brand) => (
                      <button
                        type="button"
                        disabled={!isOwner()}
                        onClick={() => {
                          brandWrite.setFailed(undefined);
                          setEditingBrand(brand());
                        }}
                        class="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-sunk/40 disabled:cursor-default disabled:hover:bg-transparent"
                      >
                        <div class="min-w-0 flex-1">
                          <div class="text-[15px] font-semibold">{brand().name}</div>
                          <div class="num text-[12.5px] text-ink-3">{brand().slug}</div>
                        </div>
                        <span class="num text-[13px] text-ink-3">{brand().productCount} бараа</span>
                        <Show when={isOwner()}>
                          <PencilIcon class="size-4 text-ink-3" />
                        </Show>
                      </button>
                    )}
                  </For>
                </div>
              </Show>
            </Show>
          </div>
        </Loading>
      </Errored>

      <Drawer
        open={editingBrand() !== undefined}
        title={editingBrand() === "new" ? "Шинэ брэнд" : "Брэнд засах"}
        onClose={() => setEditingBrand(undefined)}
      >
        <Show when={editingBrand()} keyed>
          {(target) => (
            <BrandForm
              initial={target === "new" ? undefined : target}
              busy={brandWrite.busy()}
              failed={brandWrite.failed()}
              onSave={(input) =>
                void brandWrite.write(
                  ApiClient.use((api) => api.saveBrand(input)),
                  () => setEditingBrand(undefined),
                )
              }
            />
          )}
        </Show>
      </Drawer>

      <Drawer
        open={editingCategory() !== undefined}
        title={editingCategory() === "new" ? "Шинэ ангилал" : "Ангилал засах"}
        onClose={() => setEditingCategory(undefined)}
      >
        <Show when={editingCategory()} keyed>
          {(target) => (
            <CategoryForm
              initial={target === "new" ? undefined : target}
              busy={categoryWrite.busy()}
              failed={categoryWrite.failed()}
              onSave={(input) =>
                void categoryWrite.write(
                  ApiClient.use((api) => api.saveCategory(input)),
                  () => setEditingCategory(undefined),
                )
              }
            />
          )}
        </Show>
      </Drawer>
    </div>
  );
}

function BrandForm(props: {
  initial: BrandRow | undefined;
  busy: boolean;
  failed: Failure | undefined;
  onSave: (input: {
    id?: BrandRow["id"];
    name: string;
    slug?: string;
    logo: string | null;
  }) => void;
}) {
  const init = untrack(() => props.initial);
  const [name, setName] = createSignal(init?.name ?? "");
  const [slug, setSlug] = createSignal(init?.slug ?? "");
  const [logo, setLogo] = createSignal(init?.logo ?? "");

  return (
    <div class="grid gap-3 pb-4">
      <label class="grid gap-1">
        <span class="label">Нэр</span>
        <input
          class="input"
          value={name()}
          onInput={(event) => setName(event.currentTarget.value)}
        />
      </label>
      <label class="grid gap-1">
        <span class="label">Slug (хоосон үлдээвэл автоматаар)</span>
        <input
          class="input num"
          value={slug()}
          onInput={(event) => setSlug(event.currentTarget.value)}
        />
      </label>
      <label class="grid gap-1">
        <span class="label">Лого URL</span>
        <input
          class="input num"
          value={logo()}
          onInput={(event) => setLogo(event.currentTarget.value)}
        />
      </label>
      <div class="pt-2">
        <SaveButton
          failed={props.failed}
          disabled={props.busy || name().trim().length === 0}
          onClick={() =>
            props.onSave({
              id: init?.id,
              name: name().trim(),
              slug: slug().trim().length > 0 ? slug().trim() : undefined,
              logo: logo().trim().length > 0 ? logo().trim() : null,
            })
          }
        >
          Хадгалах
        </SaveButton>
      </div>
    </div>
  );
}

function CategoryForm(props: {
  initial: CategoryRow | undefined;
  busy: boolean;
  failed: Failure | undefined;
  onSave: (input: {
    id?: CategoryRow["id"];
    name: string;
    slug?: string;
    position: number;
  }) => void;
}) {
  const init = untrack(() => props.initial);
  const [name, setName] = createSignal(init?.name ?? "");
  const [slug, setSlug] = createSignal(init?.slug ?? "");
  const [position, setPosition] = createSignal(String(init?.position ?? 0));

  const parsedPos = () => Number(position().trim());

  return (
    <div class="grid gap-3 pb-4">
      <label class="grid gap-1">
        <span class="label">Нэр</span>
        <input
          class="input"
          value={name()}
          onInput={(event) => setName(event.currentTarget.value)}
        />
      </label>
      <label class="grid gap-1">
        <span class="label">Slug (хоосон үлдээвэл автоматаар)</span>
        <input
          class="input num"
          value={slug()}
          onInput={(event) => setSlug(event.currentTarget.value)}
        />
      </label>
      <label class="grid gap-1">
        <span class="label">Дараалал</span>
        <input
          class="input num"
          inputmode="numeric"
          value={position()}
          onInput={(event) => setPosition(event.currentTarget.value)}
        />
      </label>
      <div class="pt-2">
        <SaveButton
          failed={props.failed}
          disabled={
            props.busy ||
            name().trim().length === 0 ||
            !Number.isSafeInteger(parsedPos()) ||
            parsedPos() < 0
          }
          onClick={() =>
            props.onSave({
              id: init?.id,
              name: name().trim(),
              slug: slug().trim().length > 0 ? slug().trim() : undefined,
              position: parsedPos(),
            })
          }
        >
          Хадгалах
        </SaveButton>
      </div>
    </div>
  );
}
