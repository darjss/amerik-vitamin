import { money } from "@amerik/sdk/format";
import { createEffect, createSignal, For, onSettled, Show, untrack } from "solid-js";

import { searchResults } from "../frames/search-actions";
import { useCart } from "../lib/cart";
import { POCKET_ART, SHOP_LINKS } from "../lib/navigation";
import { sewAndHop } from "../lib/quick-add";
import { clearSearches, recentSearches, rememberSearch } from "../lib/recent-searches";
import { reportSearch } from "../lib/report-search";
import { readSearchPlace, saveSearchPlace } from "../lib/search-place";
import { SHORTEST_SEARCH } from "../lib/search-words";
import type { SearchResults } from "../lib/search-results";
import { FACEBOOK_PAGE_URL } from "../lib/seo";
import { Button, ButtonLink, TextButton, TextLink } from "../ui/Button";
import { Chip, ChipLink } from "../ui/Form";
import { PhotoPatch } from "../ui/Photo";
import { Pocket } from "../ui/Pocket";
import { Heading } from "../ui/Text";
import styles from "../ui/search.module.css";
import { Art } from "./Art";
import { StoreImage } from "./StoreImage";

const PAUSE_MS = 50;

const SETTLED_MS = 1500;

const THREAD_END = 52;

const ROW = "[data-row]";

const ARROWS = new Map([
  ["ArrowDown", 1],
  ["ArrowUp", -1],
]);

const POCKETS = SHOP_LINKS.flatMap((link) => {
  const art = POCKET_ART.get(link.href);

  return art ? [{ ...link, art }] : [];
});

const answers = new Map<string, SearchResults>();

const answerKey = (query: string, strength: string | null) => `${query}|${strength}`;

const lookUp = async (query: string, strength: string | null) => {
  const key = answerKey(query, strength);
  const known = answers.get(key);

  return (
    known ??
    (await searchResults(query, strength).then(
      (found) => {
        answers.set(key, found);

        return found;
      },
      () => undefined,
    ))
  );
};

const pen = document.createElement("canvas").getContext("2d");

const sew = (input: HTMLInputElement, thread: HTMLElement) => {
  const font = getComputedStyle(input);
  const padding = Number.parseFloat(font.paddingLeft);
  const _inked = pen ? (pen.font = font.font) : undefined;
  const written = pen?.measureText(input.value).width ?? 0;
  const room = input.clientWidth - padding * 2 - THREAD_END;

  const from =
    input.getBoundingClientRect().left - thread.parentElement!.getBoundingClientRect().left;

  thread.style.setProperty("--from", `${from + padding}px`);
  thread.style.setProperty("--room", `${room}px`);
  thread.style.setProperty("--inked", `${written}px`);
  thread.toggleAttribute("data-sewn", written > 0 && written <= room);
};

const CHIP_ARROWS = new Map([
  ["ArrowRight", "nextElementSibling"],
  ["ArrowLeft", "previousElementSibling"],
] as const);

const focusChip = (event: KeyboardEvent) => {
  const chip = document.activeElement?.closest("[role=radio]");
  const beside = chip && CHIP_ARROWS.get(event.key as "ArrowLeft" | "ArrowRight");
  const next = beside ? chip[beside] : undefined;

  return next instanceof HTMLElement ? (event.preventDefault(), next.focus()) : undefined;
};

const focusRow = (input: HTMLInputElement, scroller: HTMLElement, step: number) => {
  const stops = [input, ...scroller.querySelectorAll<HTMLElement>(ROW)];

  const at = Math.max(
    0,
    stops.findIndex((stop) => stop === document.activeElement),
  );

  stops[Math.min(stops.length - 1, Math.max(0, at + step))]?.focus();
};

function Before(props: { onPick: (query: string) => void }) {
  const [recent, setRecent] = createSignal(recentSearches());

  return (
    <>
      <Show when={recent().length > 0}>
        <div class="flex items-center justify-between">
          <Heading size="label">Өмнө нь хайсан</Heading>
          <TextButton
            class="min-h-11"
            onClick={() => {
              clearSearches();
              setRecent([]);
            }}
          >
            Цэвэрлэх
          </TextButton>
        </div>
        <div class="mb-6">
          <For each={recent()}>
            {(query) => (
              <button
                type="button"
                data-row=""
                class={styles.recent}
                onClick={() => props.onPick(query)}
              >
                {query}
              </button>
            )}
          </For>
        </div>
      </Show>
      <nav class="grid grid-cols-3 gap-x-2 gap-y-3 pt-2" aria-label="Түгээмэл ангилал">
        <For each={POCKETS} keyed={false}>
          {(kind, index) => (
            <Pocket href={kind().href} label={kind().label} index={index} current={false}>
              <Art
                name={kind().art.name}
                width={kind().art.width}
                height={kind().art.height}
                eager
              />
            </Pocket>
          )}
        </For>
      </nav>
    </>
  );
}

function Row(props: { row: SearchResults["rows"][number] }) {
  const cart = useCart();
  const seed = () => props.row.seed;

  return (
    <div class={styles.row} data-hop="">
      <a href={`/p/${seed().slug}`} data-row="" class={styles.link}>
        <PhotoPatch frame="thumb" class="size-18 flex-none">
          <StoreImage src={seed().image ?? undefined} width={90} alt="" eager />
        </PhotoPatch>
        <span class="min-w-0 flex-1">
          <b class="line-clamp-2 text-md leading-tight font-bold">{props.row.title}</b>
          <span class="block text-sm text-ink-muted">{props.row.details}</span>
          <span class="flex flex-wrap items-baseline gap-x-2">
            <b class="text-lg font-black tracking-tight tabular-nums">{money(seed().price)}</b>
            <span class="text-sm text-ink-muted">{props.row.note}</span>
          </span>
        </span>
      </a>
      <Show when={!props.row.soldOut}>
        <button
          type="button"
          class="sew-button"
          aria-label={`Сагсанд нэмэх · ${seed().nameMn}`}
          onClick={(event) => {
            cart.addItem(seed(), 1);
            sewAndHop(event.currentTarget);
          }}
        >
          +
        </button>
      </Show>
    </div>
  );
}

export function SearchPanel(props: { input: HTMLInputElement }) {
  const place = readSearchPlace();
  const [answer, setAnswer] = createSignal<{ query: string; found: SearchResults | undefined }>();
  const written = untrack(() => props.input.value.trim());
  let asked = { query: written, strength: place?.strength ?? null, turn: 0 };
  let shownTurn = -1;
  let top = place?.top ?? 0;
  let scroller!: HTMLDivElement;
  let thread!: HTMLDivElement;
  let pause: ReturnType<typeof setTimeout> | undefined;
  let settling: ReturnType<typeof setTimeout> | undefined;

  const load = async ({ query, strength, turn }: typeof asked) => {
    const long = query.length >= SHORTEST_SEARCH;
    const found = long ? await lookUp(query, strength) : undefined;
    const isLatest = turn === asked.turn;
    const isNews = turn > shownTurn && (found?.total ?? 0) > 0;

    const _shown =
      isLatest || isNews
        ? ((shownTurn = turn), setAnswer({ query: long ? query : "", found }))
        : undefined;

    const _rested = isLatest ? thread.removeAttribute("data-busy") : undefined;
  };

  const ask = (query: string, strength: string | null = null) => {
    clearTimeout(pause);
    clearTimeout(settling);
    asked = { query, strength, turn: asked.turn + 1 };
    thread.toggleAttribute(
      "data-busy",
      query.length >= SHORTEST_SEARCH && !answers.has(answerKey(query, strength)),
    );
    saveSearchPlace({ query, strength, top: 0 });
    void load(asked);
  };

  const settle = (query: string) => {
    rememberSearch(query);
    reportSearch(query);
  };

  const retry = () => ask(asked.query, asked.strength);

  createEffect(
    () => answer(),
    (shown) => {
      clearTimeout(settling);
      settling = shown?.found ? setTimeout(() => settle(shown.query), SETTLED_MS) : undefined;
      const _placed = shown?.found ? ((scroller.scrollTop = top), (top = 0)) : undefined;
    },
  );

  const keep = () => {
    const query = props.input.value.trim();

    settle(query);
    saveSearchPlace({
      query,
      strength: query === asked.query ? asked.strength : null,
      top: scroller.scrollTop,
    });
  };

  onSettled(() => {
    const input = props.input;
    const dialog = input.closest("dialog");

    const onInput = () => {
      sew(input, thread);
      clearTimeout(pause);
      pause = setTimeout(() => ask(input.value.trim()), PAUSE_MS);
    };

    const onKey = (event: KeyboardEvent) => {
      const step = ARROWS.get(event.key) ?? 0;

      focusChip(event);

      const _moved =
        step === 0 ? undefined : (event.preventDefault(), focusRow(input, scroller, step));

      const _closed =
        event.key === "Escape" ? (event.preventDefault(), dialog?.close()) : undefined;
    };

    input.classList.add(styles.clearable ?? "");
    sew(input, thread);
    void load(asked);
    input.addEventListener("input", onInput);
    input.form?.addEventListener("submit", keep, true);
    dialog?.addEventListener("keydown", onKey);
    window.addEventListener("online", retry);

    return () => {
      clearTimeout(pause);
      clearTimeout(settling);
      input.removeEventListener("input", onInput);
      input.form?.removeEventListener("submit", keep, true);
      dialog?.removeEventListener("keydown", onKey);
      window.removeEventListener("online", retry);
    };
  });

  return (
    <>
      <div
        ref={(element) => {
          thread = element;
        }}
        class={styles.thread}
        data-lost={answer()?.found?.total === 0 ? "true" : undefined}
      />
      <div
        ref={(element) => {
          scroller = element;
        }}
        class={styles.scroller}
        onClick={(event) =>
          event.target instanceof Element && event.target.closest("a") ? keep() : undefined
        }
      >
        <Show
          when={answer()?.query}
          fallback={
            <Show when={answer()}>
              <Before
                onPick={(query) => {
                  props.input.value = query;
                  sew(props.input, thread);
                  ask(query);
                }}
              />
            </Show>
          }
        >
          {(query) => (
            <Show
              when={answer()?.found}
              fallback={
                <div role="alert" class="py-6 text-center">
                  <p class="text-md font-bold">
                    {navigator.onLine
                      ? "Хайлт ачаалсангүй."
                      : "Интернэт алга. Холболтоо шалгаарай."}
                  </p>
                  <Button tone="ink" class="mt-4" onClick={retry}>
                    Дахин оролдох
                  </Button>
                </div>
              }
            >
              {(found) => (
                <Show
                  when={found().total > 0}
                  fallback={
                    <div class="py-6 text-center text-md" role="status">
                      <Heading as="h2" class="mb-2">
                        «{query()}» манайд алга.
                      </Heading>
                      <TextLink href={FACEBOOK_PAGE_URL} target="_blank" rel="noopener noreferrer">
                        Facebook-ээр асуух
                      </TextLink>
                    </div>
                  }
                >
                  <div class={styles.chips}>
                    <For each={found().shelves} keyed={(shelf) => shelf.href}>
                      {(shelf) => (
                        <ChipLink href={shelf().href} current={false}>
                          {shelf().label}
                        </ChipLink>
                      )}
                    </For>
                    <div class="contents" role="radiogroup" aria-label="Тун">
                      <For each={found().strengths}>
                        {(strength) => (
                          <Chip
                            checked={found().strength === strength}
                            onSelect={() =>
                              ask(query(), found().strength === strength ? "" : strength)
                            }
                          >
                            {strength}
                          </Chip>
                        )}
                      </For>
                    </div>
                  </div>
                  <Show when={found().missing}>
                    {(strength) => (
                      <p class="pb-2 text-md font-bold" role="status">
                        {strength()} тунтай нь манайд алга. Бусад тун:
                      </p>
                    )}
                  </Show>
                  <For each={found().rows} keyed={(row) => row.seed.id}>
                    {(row) => <Row row={row()} />}
                  </For>
                  <ButtonLink
                    href={`/c/all?q=${encodeURIComponent(query())}`}
                    data-row=""
                    class="mt-4 w-full"
                  >
                    Бүх {found().total} илэрцийг харах
                  </ButtonLink>
                </Show>
              )}
            </Show>
          )}
        </Show>
      </div>
    </>
  );
}
