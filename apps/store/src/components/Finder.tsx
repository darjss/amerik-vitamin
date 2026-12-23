import { money } from "@amerik/sdk/format";
import { createMemo, createSignal, For, Loading, onSettled, Show } from "solid-js";

import { finderPicks } from "../frames/catalog-frame";
import { useCart } from "../lib/cart";
import type { FinderPriority } from "../lib/finder";
import { FINDER_PRIORITIES, FINDER_TOPICS } from "../lib/finder";
import { Art } from "./Art";
import { StoreImage } from "./StoreImage";

type FinderTopic = (typeof FINDER_TOPICS)[number];

function FinderResults(props: {
  topic: FinderTopic;
  option: number;
  priority: FinderPriority;
  close: () => void;
}) {
  const cart = useCart();

  const picks = createMemo(() =>
    finderPicks({ topic: props.topic.slug, option: props.option, priority: props.priority }),
  );

  return (
    <>
      <For each={picks()} keyed={(pick) => pick.seed.id} fallback={<p>Тохирох бараа алга.</p>}>
        {(pick) => (
          <div class="pick">
            <a href={`/p/${pick().seed.slug}`} class="row-span-2" onClick={() => props.close()}>
              <StoreImage
                src={pick().seed.image ?? undefined}
                alt=""
                width={120}
                eager
                class="mul"
              />
            </a>
            <a
              href={`/p/${pick().seed.slug}`}
              class="text-[15px] font-semibold leading-snug"
              onClick={() => props.close()}
            >
              {pick().seed.nameMn}
            </a>
            <div class="flex items-end justify-between gap-3">
              <div class="text-[14px] tabular-nums text-ink-muted">
                <b class="block text-[19px] text-ink">{money(pick().seed.price)}</b>
                <Show when={pick().days}>
                  {(days) => (
                    <>
                      {days()} хоног хүрнэ
                      <br />
                      Өдөрт {money(pick().perDay ?? 0)}
                    </>
                  )}
                </Show>
              </div>
              <button
                type="button"
                class="inkbtn"
                onClick={() => {
                  cart.addItem(pick().seed, 1);
                  props.close();
                  cart.openCart();
                }}
              >
                Сагслах
              </button>
            </div>
          </div>
        )}
      </For>
      <a class="stitch mt-5 inline-block" href={`/c/${props.topic.slug}`}>
        Бүгдийг харах
      </a>
    </>
  );
}

export function Finder(props: { close: () => void }) {
  let dialog!: HTMLDialogElement;
  const [topic, setTopic] = createSignal<FinderTopic>();
  const [option, setOption] = createSignal<number>();
  const [priority, setPriority] = createSignal<FinderPriority>();

  const title = () =>
    priority()
      ? "Эдгээрээс сонгоорой"
      : option() !== undefined
        ? "Юу нь чухал вэ?"
        : (topic()?.question ?? "Юу хайж байна?");

  const back = () =>
    priority()
      ? setPriority(undefined)
      : option() !== undefined
        ? setOption(undefined)
        : setTopic(undefined);

  onSettled(() => {
    dialog.showModal();
  });

  return (
    <dialog
      class="notebook"
      ref={dialog}
      onClose={() => props.close()}
      onClick={(event) => (event.target === dialog ? dialog.close() : undefined)}
      aria-labelledby="finder-title"
    >
      <button class="close" type="button" aria-label="Хаах" onClick={() => dialog.close()}>
        ×
      </button>
      <h2 id="finder-title" aria-live="polite">
        {title()}
      </h2>
      <Show when={!topic()}>
        <For each={FINDER_TOPICS} keyed={false}>
          {(entry) => (
            <button type="button" class="choice" onClick={() => setTopic(entry())}>
              <Show when={entry().art}>
                {(art) => (
                  <Art
                    folder="print"
                    name={art()}
                    width={entry().width}
                    height={entry().height}
                    eager
                  />
                )}
              </Show>
              {entry().label}
            </button>
          )}
        </For>
        <a class="choice" href="/c/kids">
          Хүүхдийн витамин
        </a>
      </Show>
      <Show when={option() === undefined && topic()}>
        {(current) => (
          <For each={current().options} keyed={false}>
            {(entry, index) => (
              <button type="button" class="choice" onClick={() => setOption(index)}>
                {entry().label}
              </button>
            )}
          </For>
        )}
      </Show>
      <Show when={option() !== undefined && !priority()}>
        <For each={FINDER_PRIORITIES} keyed={false}>
          {(entry) => (
            <button type="button" class="choice" onClick={() => setPriority(entry().key)}>
              {entry().label}
            </button>
          )}
        </For>
      </Show>
      <Show when={priority()}>
        {(key) => (
          <Show when={topic()}>
            {(current) => (
              <Loading fallback={<p>Хайж байна…</p>}>
                <FinderResults
                  topic={current()}
                  option={option() ?? 0}
                  priority={key()}
                  close={() => dialog.close()}
                />
              </Loading>
            )}
          </Show>
        )}
      </Show>
      <Show when={topic()}>
        <button type="button" class="stitch mt-5 block" onClick={back}>
          Буцах
        </button>
      </Show>
      <p class="mt-5 text-[14px] text-ink-muted">
        Хэдэн IU, хэдэн мг уухаа эмчээсээ асуугаарай. Энд зөвхөн шошго, үнээр шүүнэ.
      </p>
    </dialog>
  );
}
