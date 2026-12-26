import { ProductId } from "@amerik/contracts";
import type { SearchGroup } from "@amerik/db";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Result from "effect/Result";

const CYRILLIC_TO_LATIN = new Map(
  Object.entries({
    а: "a",
    б: "b",
    в: "v",
    г: "g",
    д: "d",
    е: "e",
    ё: "yo",
    ж: "j",
    з: "z",
    и: "i",
    й: "i",
    к: "k",
    л: "l",
    м: "m",
    н: "n",
    о: "o",
    ө: "u",
    п: "p",
    р: "r",
    с: "s",
    т: "t",
    у: "u",
    ү: "u",
    ф: "f",
    х: "kh",
    ц: "ts",
    ч: "ch",
    ш: "sh",
    щ: "sh",
    ъ: "",
    ы: "y",
    ь: "",
    э: "e",
    ю: "yu",
    я: "ya",
  }),
);

const SOUNDS_ALIKE: ReadonlyArray<readonly [RegExp, string]> = [
  [/ph/gu, "f"],
  [/ck/gu, "k"],
  [/kh/gu, "h"],
  [/ts/gu, "ç"],
  [/ch/gu, "ĉ"],
  [/c(?=[eiy])/gu, "s"],
  [/c/gu, "k"],
  [/th/gu, "t"],
  [/q/gu, "k"],
  [/z/gu, "s"],
  [/y/gu, "i"],
  [/[wv]/gu, "b"],
  [/(\D)\1+/gu, "$1"],
];

const VITAMIN_LETTERS = new Map(
  Object.entries({
    a: "a",
    b: "b",
    c: "c",
    d: "d",
    e: "e",
    k: "k",
    а: "a",
    б: "b",
    в: "b",
    с: "c",
    ц: "c",
    д: "d",
    е: "e",
    к: "k",
  }),
);

const VITAMIN_CODES = "d3|d2|k2|k1|b12|b1|b2|b3|b5|b6|b7|b9|q10";

const CASE_ENDINGS = [
  "inhig",
  "udig",
  "nud",
  "gin",
  "gas",
  "gar",
  "toi",
  "tai",
  "tei",
  "ud",
  "in",
  "ig",
  "ni",
  "ga",
  "ge",
  "go",
  "as",
  "es",
  "os",
  "ar",
  "g",
  "a",
  "o",
  "e",
  "i",
  "d",
  "n",
  "s",
  "t",
];

const LONGEST_PHRASE = 4;

export interface SearchTerm {
  readonly spelling: string;
  readonly kind:
    | "ingredient"
    | "audience"
    | "brand"
    | "form"
    | "need"
    | "shelf"
    | "filler"
    | "link"
    | "product";
  readonly target: string;
  readonly rank: number;
}

export const normalizeSearchText = (value: string) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll(/(?<=\d),(?=\d)/gu, "")
    .replaceAll(/['’`]/gu, "")
    .replaceAll(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export const transliterateCyrillicToLatin = (value: string) =>
  Array.from(
    value
      .normalize("NFKC")
      .toLowerCase()
      .replaceAll(/(?<=\d),(?=\d)/gu, ""),
    (letter) => CYRILLIC_TO_LATIN.get(letter) ?? letter,
  ).join("");

const spellWord = (word: string) =>
  VITAMIN_LETTERS.get(word) ??
  SOUNDS_ALIKE.reduce(
    (text, [sound, letter]) => text.replaceAll(sound, letter),
    transliterateCyrillicToLatin(word),
  );

const latinCodeLetters = (token: string) =>
  token.replaceAll(/[абвсцдек](?=\d)/gu, (letter) => VITAMIN_LETTERS.get(letter) ?? letter);

const CODE_RUN = new RegExp(`^((?:${VITAMIN_CODES})+)(\\d{3,})?(\\p{L}*)$`, "u");

const CODE = new RegExp(VITAMIN_CODES, "gu");

const splitToken = (token: string): ReadonlyArray<string> => {
  const latin = latinCodeLetters(token);
  const codes = CODE_RUN.exec(latin);
  const gluedVitamin = /^(vit|vitamin|bitamin|вит|витамин)([abcdekабвсцдек])$/u.exec(latin);
  const parts = /^(\p{L}+)(\d{2,})(\p{L}*)$/u.exec(latin) ?? /^(\d{2,})(\p{L}+)$/u.exec(latin);

  return codes !== null
    ? [
        ...(codes[1]?.match(CODE) ?? []),
        codes[2] ?? "",
        (codes[3]?.length ?? 0) > 3 ? (codes[3] ?? "") : "",
      ]
    : (gluedVitamin ?? parts ?? [latin, latin]).slice(1);
};

const joinLoneCodes = (tokens: ReadonlyArray<string>) =>
  tokens.flatMap((token, index) => {
    const joined = latinCodeLetters(`${token}${tokens[index + 1] ?? ""}`);
    const previous = latinCodeLetters(`${tokens[index - 1] ?? ""}${token}`);
    const isCode = (text: string) => new RegExp(`^(${VITAMIN_CODES})$`, "u").test(text);

    return token.length === 1 && isCode(joined)
      ? [joined]
      : /^\d+$/u.test(token) && tokens[index - 1]?.length === 1 && isCode(previous)
        ? []
        : [token];
  });

const tokenize = (query: string, isWord: (spelling: string) => boolean) =>
  joinLoneCodes(normalizeSearchText(query).split(" "))
    .flatMap((token) =>
      /\d/u.test(token) && isWord(spellWord(token)) ? [token] : splitToken(token),
    )
    .filter((token) => token !== "");

export const spellSearchWord = (word: string) =>
  normalizeSearchText(word).split(" ").map(latinCodeLetters).map(spellWord).join(" ");

const MIXED_UP_VOWELS = ["a", "o"];

const lettersHeardAs = (letter: string) =>
  MIXED_UP_VOWELS.includes(letter) ? MIXED_UP_VOWELS : [letter];

export const firstSearchLetters = (query: string) =>
  Arr.dedupe([
    "b",
    ...[...normalizeSearchText(query).split(" "), ...tokenize(query, () => false)].flatMap(
      (token) => lettersHeardAs(spellWord(token).slice(0, 1)),
    ),
  ]);

const editDistance = (left: string, right: string) => {
  const rows = [Array.from({ length: right.length + 1 }, (_, column) => column)];

  for (const [i, letter] of Array.from(left).entries()) {
    const above = rows[i] ?? [];
    const row = [i + 1];

    for (const [j, other] of Array.from(right).entries()) {
      const swapped = i > 0 && j > 0 && letter === right[j - 1] && left[i - 1] === other;

      row.push(
        Math.min(
          (above[j + 1] ?? 0) + 1,
          (row[j] ?? 0) + 1,
          (above[j] ?? 0) + (letter === other ? 0 : 1),
          swapped ? (rows[i - 1]?.[j - 1] ?? 0) + 1 : Number.POSITIVE_INFINITY,
        ),
      );
    }

    rows.push(row);
  }

  return rows[left.length]?.[right.length] ?? Number.POSITIVE_INFINITY;
};

const allowedTypos = (length: number) => (length >= 8 ? 2 : length >= 5 ? 1 : 0);

const dropsOneVowel = (spelling: string, full: string) =>
  spelling.length === 4 &&
  Array.from(full).some(
    (letter, at) =>
      /[aeiou]/u.test(letter) && `${full.slice(0, at)}${full.slice(at + 1)}` === spelling,
  );

const inAnyOrder = (spelling: string) => spelling.split(" ").toSorted().join(" ");

export const indexSearchTerms = (terms: ReadonlyArray<SearchTerm>) => {
  const words = terms.filter((term) => term.kind !== "link" && term.kind !== "product");

  return {
    bySpelling: new Map(words.map((term) => [term.spelling, term])),
    singleWords: new Set(words.flatMap((term) => term.spelling.split(" "))),
    words,
    links: Map.groupBy(
      terms.filter((term) => term.kind === "link"),
      (term) => term.target,
    ),
    products: new Map(
      terms.flatMap((term) =>
        term.kind === "product"
          ? [[inAnyOrder(term.spelling), ProductId.make(term.target)] as const]
          : [],
      ),
    ),
  };
};

type SearchIndex = ReturnType<typeof indexSearchTerms>;

export const productNamed = (index: SearchIndex, query: string) =>
  index.products.get(inAnyOrder(spellSearchWord(query)));

const withoutEnding = (spelling: string) =>
  CASE_ENDINGS.flatMap((ending) =>
    spelling.endsWith(ending) && spelling.length - ending.length >= 3
      ? [spelling.slice(0, -ending.length)]
      : [],
  );

const exactTerm = (index: SearchIndex, spelling: string) =>
  Arr.findFirst([spelling, ...withoutEnding(spelling)], (candidate) =>
    index.bySpelling.has(candidate),
  ).pipe(
    Option.flatMapNullishOr((candidate) => index.bySpelling.get(candidate)),
    Option.map(Arr.of),
  );

const startingTerms = (index: SearchIndex, spelling: string) =>
  spelling.length < 2
    ? []
    : index.words.filter((term) => term.kind !== "filler" && term.spelling.startsWith(spelling));

const similarTerms = (index: SearchIndex, spelling: string) => {
  const close = index.words
    .filter(
      (term) =>
        term.kind !== "filler" &&
        term.spelling.length >= 4 &&
        !term.spelling.includes(" ") &&
        lettersHeardAs(spelling.slice(0, 1)).includes(term.spelling.slice(0, 1)) &&
        (dropsOneVowel(spelling, term.spelling) ||
          Math.abs(term.spelling.length - spelling.length) <= allowedTypos(spelling.length)),
    )
    .map((term) => ({
      term,
      distance: dropsOneVowel(spelling, term.spelling) ? 0 : editDistance(spelling, term.spelling),
    }));

  const nearest = Math.min(...close.map(({ distance }) => distance));

  return close
    .filter(({ distance }) => distance === nearest && distance <= allowedTypos(spelling.length))
    .map(({ term }) => term);
};

const nonEmpty = <A>(values: ReadonlyArray<A>) =>
  values.length === 0 ? Option.none<ReadonlyArray<A>>() : Option.some(values);

const readPhrase = (
  index: SearchIndex,
  spellings: ReadonlyArray<string>,
  start: number,
  length: number,
): Option.Option<ReadonlyArray<SearchTerm>> => {
  const phrase = spellings.slice(start, start + length);
  const isLast = start + length === spellings.length;
  const spelling = phrase.join(" ");

  const exact = Option.orElse(exactTerm(index, spelling), () =>
    Option.map(
      Option.fromNullishOr(length > 1 ? index.bySpelling.get(phrase.join("")) : undefined),
      Arr.of,
    ),
  );

  return exact.pipe(
    Option.orElse(() => nonEmpty(isLast ? startingTerms(index, spelling) : [])),
    Option.orElse(() => nonEmpty(length === 1 ? similarTerms(index, spelling) : [])),
    Option.orElse(() =>
      nonEmpty(length === 1 && spelling.length >= 3 ? startingTerms(index, spelling) : []),
    ),
  );
};

interface ReadWords {
  readonly found: ReadonlyArray<ReadonlyArray<SearchTerm>>;
  readonly unknown: ReadonlyArray<string>;
}

const readWords = (index: SearchIndex, tokens: ReadonlyArray<string>, start: number): ReadWords => {
  const spellings = tokens.map(spellWord);
  const longest = Math.min(LONGEST_PHRASE, tokens.length - start);

  return start >= tokens.length
    ? { found: [], unknown: [] }
    : Arr.findFirst(
        Array.from({ length: longest }, (_, offset) => longest - offset),
        (length) =>
          Option.map(readPhrase(index, spellings, start, length), (terms) => ({ length, terms })),
      ).pipe(
        Option.match({
          onNone: () => {
            const rest = readWords(index, tokens, start + 1);
            const token = tokens[start] ?? "";

            return token.length >= 4 && /\D/u.test(token)
              ? { ...rest, unknown: [token, ...rest.unknown] }
              : rest;
          },
          onSome: ({ length, terms }) => {
            const rest = readWords(index, tokens, start + length);

            return { ...rest, found: [terms, ...rest.found] };
          },
        }),
      );
};

const isVitaminWord = (index: SearchIndex, token: string | undefined) =>
  token !== undefined && index.bySpelling.get(spellWord(token))?.kind === "shelf";

const nameLoneVitamins = (index: SearchIndex, tokens: ReadonlyArray<string>) => {
  const hasAmount = tokens.some((token) => /^\d{3,}$/u.test(token));
  const spellings = tokens.map(spellWord);

  const startsName = (at: number) =>
    [2, 3, 4].some(
      (length) =>
        at + length <= spellings.length &&
        index.bySpelling.has(spellings.slice(at, at + length).join(" ")),
    );

  const restIsBrand = (at: number) =>
    Option.exists(
      exactTerm(index, spellings.filter((_, other) => other !== at).join(" ")),
      (terms) => terms.some((term) => term.kind === "brand"),
    );

  const isLoneVitamin = (at: number) =>
    VITAMIN_LETTERS.has(tokens[at] ?? "") &&
    (tokens.length === 1 ||
      restIsBrand(at) ||
      (hasAmount && !startsName(at)) ||
      isVitaminWord(index, tokens[at - 1]) ||
      isVitaminWord(index, tokens[at + 1]));

  return tokens.flatMap((token, at) =>
    isLoneVitamin(at)
      ? ["vitamin", VITAMIN_LETTERS.get(token) ?? token]
      : isVitaminWord(index, token) && (isLoneVitamin(at - 1) || isLoneVitamin(at + 1))
        ? []
        : [token],
  );
};

const targetsOf = (terms: ReadonlyArray<SearchTerm>, ...kinds: ReadonlyArray<SearchTerm["kind"]>) =>
  Arr.dedupe(
    Arr.filterMap(terms, (term) =>
      kinds.includes(term.kind) ? Result.succeed(term.target) : Result.failVoid,
    ),
  );

const groupOf = (index: SearchIndex, terms: ReadonlyArray<SearchTerm>): SearchGroup => {
  const linked = (target: string) => (index.links.get(target) ?? []).map((link) => link.spelling);
  const ingredients = targetsOf(terms, "ingredient");
  const needs = targetsOf(terms, "need");
  const topics = targetsOf(terms, "ingredient", "audience");

  return {
    core: ingredients.length + needs.length > 0,
    required: terms.every((term) => term.kind === "audience"),
    topics: Arr.dedupe([...topics, ...topics.flatMap(linked), ...needs.flatMap(linked)]),
    brands: targetsOf(terms, "brand"),
    forms: targetsOf(terms, "form").flatMap((form) => [form, ...linked(form)]),
    shelves: targetsOf(terms, "shelf"),
    words: [],
  };
};

const unknownGroup = (word: string): SearchGroup => ({
  core: true,
  required: false,
  topics: [],
  brands: [],
  forms: [],
  shelves: [],
  words: [word],
});

export const readSearch = (index: SearchIndex, query: string) => {
  const tokens = nameLoneVitamins(
    index,
    tokenize(query, (spelling) => index.singleWords.has(spelling)),
  );

  const amounts = tokens.filter((token) => /^\d{2,}$/u.test(token));

  const { found, unknown } = readWords(
    index,
    tokens.filter((token) => !/^\d{2,}$/u.test(token) || index.bySpelling.has(token)),
    0,
  );

  const terms = found.filter((group) => group.some((term) => term.kind !== "filler"));
  const specific = terms.filter((group) => group.some((term) => term.kind !== "shelf"));
  const named = specific.some((group) => group.some((term) => term.kind !== "form"));

  return {
    amounts,
    unknown,
    targets: Arr.dedupe(specific.flat().map((term) => term.target)),
    groups: [
      ...(specific.length > 0 ? specific : terms).map((group) => groupOf(index, group)),
      ...(named ? [] : unknown.map(unknownGroup)),
    ],
  };
};
