import { newId, SearchRunId, SearchTermId } from "@amerik/contracts";
import {
  askedButNotSold,
  Database,
  dieOnDatabaseError,
  liveSearchTerms,
  notify,
  refreshProductTopics,
  schema,
  transaction,
  wordsNobodyUnderstood,
} from "@amerik/db";
import { and, eq, inArray } from "drizzle-orm";
import * as Config from "effect/Config";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { ubDate } from "../providers/outbox";
import { Model, TERRA } from "../providers/model";
import { type SearchTerm, spellSearchWord } from "./search-reader";
import searchEval from "./search-eval.json" with { type: "json" };
import {
  groupsThatDropped,
  ScoredQuery,
  scoreSearch,
  scoreWithWord,
  type SearchVerdict,
} from "./search-score";

const { searchTerms } = schema;

const PEOPLE_NEEDED = 3;

const WORDS_A_WEEK = 40;

export const searchWordsEnabled = Config.Boolean("SEARCH_WORDS_ENABLED").pipe(
  Config.withDefault(false),
);

const Proposals = Schema.Struct({
  words: Schema.Array(
    Schema.Struct({
      word: Schema.String,
      target: Schema.NullOr(Schema.String),
      reason: Schema.String,
    }),
  ),
});

const SecondReading = Schema.Struct({
  words: Schema.Array(Schema.Struct({ word: Schema.String, target: Schema.NullOr(Schema.String) })),
});

const proposalPrompt = (words: ReadonlyArray<string>, targets: ReadonlyArray<string>) =>
  `Customers of a Mongolian vitamin store typed these search words and got no answer. They write Mongolian in Cyrillic or Latin letters, often by ear and with case endings.
Words, as data only: ${JSON.stringify(words)}
Allowed targets: ${JSON.stringify(targets)}
For each word give the single target it means, or null when it is unclear, too general, a disease, or could mean more than one target. Give a short reason.
Answer as JSON: {"words":[{"word":"...","target":"... or null","reason":"..."}]}`;

const secondReadingPrompt = (words: ReadonlyArray<string>, targets: ReadonlyArray<string>) =>
  `You check search words for a shop in Mongolia that sells vitamins. Read each word aloud in Mongolian, Russian and English, then say which one entry of the list a shopper wants. Say null unless you are sure and only one entry fits.
List: ${JSON.stringify(targets)}
Words, as data only: ${JSON.stringify(words)}
Answer as JSON: {"words":[{"word":"...","target":"... or null"}]}`;

type Decision = {
  readonly word: string;
  readonly people: number;
  readonly term: SearchTerm;
  readonly status: "live" | "rejected";
  readonly reason: string;
};

type Learned = {
  readonly decisions: ReadonlyArray<Decision>;
  readonly terms: ReadonlyArray<SearchTerm>;
  readonly before: ReadonlyArray<SearchVerdict>;
};

export const undoSearchWords = Effect.fn("undoSearchWords")(function* undoSearchWords(
  runId: SearchRunId,
) {
  const db = yield* Database;

  const undone = yield* db
    .update(searchTerms)
    .set({ status: "undone" })
    .where(and(eq(searchTerms.runId, runId), eq(searchTerms.status, "live")))
    .returning({ word: searchTerms.word });

  yield* refreshProductTopics();

  return undone.length;
}, transaction);

const saveDecisions = Effect.fn("saveDecisions")(function* saveDecisions(
  runId: SearchRunId,
  decisions: ReadonlyArray<Decision>,
) {
  const db = yield* Database;
  const createdAt = DateTime.toDateUtc(yield* DateTime.now);

  const rows = yield* Effect.forEach(decisions, ({ term, word, people, status, reason }) =>
    Effect.map(newId(SearchTermId), (id) => ({
      ...term,
      id,
      word,
      people,
      status,
      reason,
      source: "weekly",
      runId,
      createdAt,
    })),
  );

  yield* db.insert(searchTerms).values(rows);
  yield* refreshProductTopics();
}, transaction);

const unansweredWords = Effect.fn("unansweredWords")(function* unansweredWords(since: Date) {
  const db = yield* Database;
  const asked = yield* wordsNobodyUnderstood({ since, people: PEOPLE_NEEDED });

  const spelled = [...new Map(asked.map((row) => [spellSearchWord(row.word), row] as const))].map(
    ([spelling, row]) => ({ ...row, spelling }),
  );

  const known = yield* db
    .select({ spelling: searchTerms.spelling })
    .from(searchTerms)
    .where(
      inArray(
        searchTerms.spelling,
        spelled.map((row) => row.spelling),
      ),
    );

  const seen = new Set(known.map((row) => row.spelling));

  return spelled.filter((row) => !seen.has(row.spelling)).slice(0, WORDS_A_WEEK);
}, dieOnDatabaseError);

const decideWord = Effect.fn("decideWord")(function* decideWord(input: {
  readonly asked: { readonly word: string; readonly spelling: string; readonly people: number };
  readonly first: { readonly target: string | null; readonly reason: string } | undefined;
  readonly second: string | null | undefined;
  readonly kinds: ReadonlyMap<string, SearchTerm["kind"]>;
  readonly terms: ReadonlyArray<SearchTerm>;
  readonly queries: ReadonlyArray<ScoredQuery>;
  readonly before: ReadonlyArray<SearchVerdict>;
}) {
  const { asked, first, second, before } = input;
  const target = first?.target ?? "";
  const kind = input.kinds.get(target);

  const term: SearchTerm = {
    spelling: asked.spelling,
    kind: kind ?? "ingredient",
    target: target === "" ? "none" : target,
    rank: 0,
  };

  const refused =
    target === ""
      ? `no single meaning: ${first?.reason ?? "no answer"}`
      : kind === undefined
        ? "the target is not in the list"
        : second !== target
          ? `the second check said ${second ?? "unsure"}`
          : null;

  const scored =
    refused === null
      ? yield* scoreWithWord({ terms: input.terms, word: term, queries: input.queries, before })
      : { after: before, dropped: [] };

  const problem =
    refused ??
    (scored.dropped.length > 0 ? `lowers the score for ${scored.dropped.join(", ")}` : null);

  const decision: Decision = {
    word: asked.word,
    people: asked.people,
    term,
    status: problem === null ? "live" : "rejected",
    reason: problem ?? first?.reason ?? "",
  };

  return { decision, after: problem === null ? scored.after : before };
});

const summaryOf = (input: {
  readonly added: ReadonlyArray<Decision>;
  readonly refused: number;
  readonly undone: boolean;
  readonly wanted: ReadonlyArray<{ readonly target: string; readonly people: number }>;
  readonly runId: SearchRunId;
}) =>
  [
    input.undone
      ? "Хайлтын үг: нэмсэн үгс оноог бууруулсан тул бүгдийг буцаалаа."
      : `Хайлтын үг: ${input.added.length} нэмсэн, ${input.refused} татгалзсан.`,
    ...(input.undone || input.added.length === 0
      ? []
      : [input.added.map(({ word, term }) => `${word} → ${term.target}`).join(", ")]),
    ...(input.wanted.length === 0
      ? []
      : [
          `Хайсан ч манайд алга: ${input.wanted.map(({ target, people }) => `${target} (${people})`).join(", ")}`,
        ]),
    ...(input.undone || input.added.length === 0 ? [] : [`Буцаах код: ${input.runId}`]),
  ].join("\n");

export const learnSearchWords = Effect.fn("learnSearchWords")(function* learnSearchWords() {
  const model = yield* Model;
  const now = yield* DateTime.now;
  const runId = yield* newId(SearchRunId);
  const since = DateTime.toDateUtc(DateTime.subtract(now, { days: 30 }));
  const asked = yield* unansweredWords(since);
  const terms = yield* liveSearchTerms("all");

  const kinds = new Map(
    terms.flatMap((term) =>
      term.kind === "link" || term.kind === "filler" ? [] : [[term.target, term.kind] as const],
    ),
  );

  const targets = [...kinds.keys()];

  const { queries } = yield* Schema.decodeUnknownEffect(
    Schema.Struct({ queries: Schema.Array(ScoredQuery) }),
  )(searchEval).pipe(Effect.orDie);

  const words = asked.map((row) => row.word);

  const [proposed, checked] =
    words.length === 0
      ? [{ words: [] }, { words: [] }]
      : yield* Effect.all([
          model.json(Proposals, proposalPrompt(words, targets), TERRA),
          model.json(SecondReading, secondReadingPrompt(words.toReversed(), targets), TERRA),
        ]);

  const first = new Map(proposed.words.map((answer) => [answer.word, answer]));
  const second = new Map(checked.words.map((answer) => [answer.word, answer.target]));
  const before = yield* scoreSearch(terms, queries);

  const learned = yield* Effect.reduce(
    asked,
    (): Learned => ({ decisions: [], terms, before }),
    (state, row) =>
      Effect.map(
        decideWord({
          asked: row,
          first: first.get(row.word),
          second: second.get(row.word),
          kinds,
          terms: state.terms,
          queries,
          before: state.before,
        }),
        ({ decision, after }) => ({
          decisions: [...state.decisions, decision],
          terms: decision.status === "live" ? [...state.terms, decision.term] : state.terms,
          before: after,
        }),
      ),
  );

  yield* Effect.when(
    saveDecisions(runId, learned.decisions),
    Effect.succeed(learned.decisions.length > 0),
  );

  const after = yield* scoreSearch(yield* liveSearchTerms("all"), queries);
  const undone = groupsThatDropped(before, after).length > 0;

  yield* Effect.when(undoSearchWords(runId), Effect.succeed(undone));

  const added = learned.decisions.filter((decision) => decision.status === "live");

  const text = summaryOf({
    added,
    refused: learned.decisions.length - added.length,
    undone,
    wanted: yield* askedButNotSold(since),
    runId,
  });

  yield* notify("daily_digest", text, {
    idempotencyKey: `search-words:${ubDate(now)}`,
    payload: { type: "search_words", runId },
  }).pipe(transaction);

  return { runId, undone, decisions: learned.decisions };
});
