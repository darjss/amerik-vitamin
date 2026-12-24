import { money } from "@amerik/sdk/format";
import { createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";

import { finderPicks } from "../frames/catalog-frame";
import { useCart } from "../lib/cart";
import type { FinderPriority } from "../lib/finder";
import { FINDER_PRIORITIES, FINDER_TOPICS } from "../lib/finder";
import { Button, TextButton, TextLink } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Choice, ChoiceLink } from "../ui/Form";
import { PhotoPatch } from "../ui/Photo";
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
          <div class="grid grid-cols-[84px_1fr] gap-x-3.5 gap-y-1 border-b-2 border-dashed border-line py-3.5">
            <a href={`/p/${pick().seed.slug}`} class="row-span-2" onClick={() => props.close()}>
              <PhotoPatch frame="thumb" class="h-24">
                <StoreImage src={pick().seed.image ?? undefined} alt="" width={120} eager />
              </PhotoPatch>
            </a>
            <a
              href={`/p/${pick().seed.slug}`}
              class="text-base font-semibold leading-snug"
              onClick={() => props.close()}
            >
              {pick().seed.nameMn}
            </a>
            <div class="flex items-end justify-between gap-3">
              <div class="text-sm tabular-nums text-ink-muted">
                <b class="block text-lg text-ink">{money(pick().seed.price)}</b>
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
              <Button
                tone="ink"
                onClick={() => {
                  cart.addItem(pick().seed, 1);
                  props.close();
                  cart.openCart();
                }}
              >
                Сагслах
              </Button>
            </div>
          </div>
        )}
      </For>
      <TextLink class="mt-5 inline-block" href={`/c/${props.topic.slug}`}>
        Бүгдийг харах
      </TextLink>
    </>
  );
}

export function Finder(props: { close: () => void }) {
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

  return (
    <Dialog side="middle" title={title()} onClose={() => props.close()}>
      {(close) => (
        <>
          <Show when={!topic()}>
            <For each={FINDER_TOPICS} keyed={false}>
              {(entry, index) => (
                <Choice index={index} onSelect={() => setTopic(entry())}>
                  <Show when={entry().art}>
                    {(art) => (
                      <Art
                        folder="print"
                        name={art()}
                        width={entry().width}
                        height={entry().height}
                        eager
                        class="size-11 object-contain"
                      />
                    )}
                  </Show>
                  {entry().label}
                </Choice>
              )}
            </For>
            <ChoiceLink index={FINDER_TOPICS.length} href="/c/kids">
              Хүүхдийн витамин
            </ChoiceLink>
          </Show>
          <Show when={option() === undefined && topic()}>
            {(current) => (
              <For each={current().options} keyed={false}>
                {(entry, index) => (
                  <Choice index={index} onSelect={() => setOption(index)}>
                    {entry().label}
                  </Choice>
                )}
              </For>
            )}
          </Show>
          <Show when={option() !== undefined && !priority()}>
            <For each={FINDER_PRIORITIES} keyed={false}>
              {(entry, index) => (
                <Choice index={index} onSelect={() => setPriority(entry().key)}>
                  {entry().label}
                </Choice>
              )}
            </For>
          </Show>
          <Show when={priority()}>
            {(key) => (
              <Show when={topic()}>
                {(current) => (
                  <Errored
                    fallback={(_error, retry) => (
                      <div role="alert">
                        <p class="mb-4 text-md">Бараа ачаалсангүй. Дахин оролдоно уу.</p>
                        <Button tone="ink" onClick={retry}>
                          Дахин оролдох
                        </Button>
                      </div>
                    )}
                  >
                    <Loading fallback={<p>Хайж байна…</p>}>
                      <FinderResults
                        topic={current()}
                        option={option() ?? 0}
                        priority={key()}
                        close={close}
                      />
                    </Loading>
                  </Errored>
                )}
              </Show>
            )}
          </Show>
          <Show when={topic()}>
            <TextButton class="mt-5 block" onClick={back}>
              Буцах
            </TextButton>
          </Show>
          <p class="mt-5 text-sm text-ink-muted">
            Хэдэн IU, хэдэн мг уухаа эмчээсээ асуугаарай. Энд зөвхөн шошго, үнээр шүүнэ.
          </p>
        </>
      )}
    </Dialog>
  );
}
