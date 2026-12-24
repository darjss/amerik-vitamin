import { AmazonSource, DraftId, DraftState, PhotoSource } from "@amerik/contracts";
import type { CatalogOptions, DraftSource } from "@amerik/contracts";
import { useSearchParams } from "@solidjs/router";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import {
  createMemo,
  createSignal,
  Errored,
  For,
  Loading,
  onSettled,
  Show,
  untrack,
} from "solid-js";
import CameraIcon from "~icons/ph/camera";
import CaretRightIcon from "~icons/ph/caret-right-bold";
import CheckIcon from "~icons/ph/check-bold";
import DotIcon from "~icons/ph/dot-outline-fill";
import LinkIcon from "~icons/ph/link-bold";
import PencilIcon from "~icons/ph/pencil-simple";
import SparkleIcon from "~icons/ph/sparkle";

import { ApiClient, createWrite, runEffect } from "@amerik/sdk";

import { NavBar } from "../../components/Bars";
import { FormSkeleton } from "../../components/Skeletons";
import { Failed, Note, Problem } from "../../components/Ui";
import { blank, DraftForm } from "../../features/products/ProductForm";
import { button, cx } from "../../lib/styles";

const toJpeg = async (file: File) => {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const url = canvas.toDataURL("image/jpeg", 0.85);

  return url.slice(url.indexOf(",") + 1);
};

export default function NewProductPage() {
  const [params, setParams] = useSearchParams<{ draft?: string; manual?: string; url?: string }>();
  const options = createMemo(() => runEffect(ApiClient.use((api) => api.catalogOptions())));
  const [url, setUrl] = createSignal(untrack(() => params.url ?? ""));
  const { write, busy, failed } = createWrite();

  const draftId = () => Option.getOrUndefined(Schema.decodeUnknownOption(DraftId)(params.draft));

  const start = (source: DraftSource) =>
    write(
      ApiClient.use((api) => api.startDraft({ source })),
      (draft) => setParams({ draft, manual: undefined }),
    );

  const pickPhoto = async (file: File | undefined) =>
    file === undefined ? undefined : await start(PhotoSource.make({ jpeg: await toJpeg(file) }));

  return (
    <div class="pb-28 lg:max-w-[700px]">
      <NavBar back="/products" backLabel="Бараа" title="Шинэ бараа" />

      <Errored fallback={(error) => <Problem error={error()} />}>
        <Show
          when={draftId()}
          keyed
          fallback={
            <Show
              when={params.manual}
              fallback={
                <div class="grid gap-3.5 pt-2">
                  <h1 class="display px-1 text-[22px] font-semibold">Юунаас унших вэ?</h1>
                  <p class="px-1 text-[14px] text-ink-2">
                    AI Amazon-оос мэдээлэл, зураг олж, тайлбар бичээд маягтыг бөглөнө.
                  </p>

                  <label class="card flex cursor-pointer items-center gap-3.5 p-4 transition-colors hover:bg-sunk/40">
                    <span class="grid size-12 flex-none place-items-center rounded-full bg-accent-soft text-accent-text">
                      <CameraIcon class="size-6" />
                    </span>
                    <span class="flex-1">
                      <b class="block text-[15.5px] font-bold">Савны зураг авах</b>
                      <span class="text-[13px] text-ink-2">Шошго нь харагдаж байвал болно</span>
                    </span>
                    <CaretRightIcon class="size-4 flex-none text-ink-3" />
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      disabled={busy()}
                      onChange={(event) => void pickPhoto(event.currentTarget.files?.[0])}
                      class="sr-only"
                    />
                  </label>

                  <div class="card grid gap-3 p-4">
                    <span class="flex items-center gap-2 text-[15px] font-semibold">
                      <LinkIcon class="size-5" />
                      Amazon холбоос
                    </span>
                    <input
                      type="url"
                      inputmode="url"
                      placeholder="https://www.amazon.com/dp/…"
                      value={url()}
                      onInput={(event) => setUrl(event.currentTarget.value.trim())}
                      class="input"
                    />
                    <button
                      type="button"
                      disabled={busy() || !/amazon\.|amzn\.|\/\/a\.co\//iu.test(url())}
                      onClick={() => void start(AmazonSource.make({ url: url() }))}
                      class={button({ tone: "primary", wide: true })}
                    >
                      <SparkleIcon class="size-4" />
                      Унших
                    </button>
                  </div>

                  <Failed failure={failed()} />

                  <button
                    type="button"
                    onClick={() => setParams({ manual: "1" })}
                    class={cx(button(), "justify-self-center")}
                  >
                    <PencilIcon class="size-4" />
                    Гараар бөглөх
                  </button>
                </div>
              }
            >
              <Loading fallback={<FormSkeleton />}>
                <DraftForm initial={blank} existing={null} options={options()} />
              </Loading>
            </Show>
          }
        >
          {(id) => <DraftRun id={id} options={options()} />}
        </Show>
      </Errored>
    </div>
  );
}

const LOST_DRAFT = DraftState.members[2].make({ reason: "failed" });

function DraftRun(props: { id: DraftId; options: CatalogOptions }) {
  const [, setParams] = useSearchParams<{ draft?: string }>();

  const state = createMemo(() => {
    const draftId = props.id;

    return runEffect(
      ApiClient.use((api) => api.getDraft({ draftId })).pipe(
        Effect.repeat({
          schedule: Schedule.spaced("2 seconds"),
          until: (current) => !Predicate.isTagged(current, "running"),
        }),
        Effect.catchTag("DraftNotFound", () => Effect.succeed(LOST_DRAFT)),
      ),
    );
  });

  return (
    <Loading fallback={<Progress />}>
      {Match.valueTags(state(), {
        running: () => null,
        ready: (ready) => (
          <DraftForm initial={ready.draft} existing={ready.existing} options={props.options} />
        ),
        failed: (failure) => (
          <div class="grid gap-3.5 pt-3">
            <Note large>
              {failure.reason === "not_a_product_page"
                ? "Энэ холбоос Amazon-ий барааны хуудас биш байна."
                : "Уншиж чадсангүй."}
            </Note>
            <button
              type="button"
              onClick={() => setParams({ draft: undefined })}
              class={button({ wide: true })}
            >
              Дахин оролдох
            </button>
          </div>
        ),
      })}
    </Loading>
  );
}

const steps = [
  "Amazon-оос хайж байна",
  "Мэдээлэл бөглөж байна",
  "Тайлбар бичиж байна",
  "Зураг шүүж байна",
];

function Progress() {
  const [seconds, setSeconds] = createSignal(0);

  onSettled(() => {
    const timer = setInterval(() => setSeconds((value) => value + 1), 1000);

    return () => clearInterval(timer);
  });

  const step = () => Math.min(steps.length - 1, Math.floor(seconds() / 20));

  return (
    <div class="pt-3">
      <div class="card grid gap-4 p-5">
        <div class="flex items-center gap-3">
          <span class="size-5 flex-none animate-spin rounded-full border-2 border-line border-t-ink" />
          <b class="flex-1 text-[16px] font-bold">{steps[step()]}</b>
          <span class="num text-[13px] text-ink-3">{seconds()} сек</span>
        </div>
        <div class="grid gap-2">
          <For each={steps}>
            {(name, index) => (
              <div
                class={cx(
                  "flex items-center gap-2.5 text-[14px]",
                  index() < step()
                    ? "text-ink"
                    : index() === step()
                      ? "font-semibold text-ink"
                      : "text-ink-3",
                )}
              >
                <Show when={index() < step()} fallback={<DotIcon class="size-4 flex-none" />}>
                  <CheckIcon class="size-4 flex-none text-ok" />
                </Show>
                {name}
              </div>
            )}
          </For>
        </div>
      </div>
    </div>
  );
}
