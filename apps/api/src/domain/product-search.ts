const CYRILLIC_TO_LATIN = {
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
};

const LATIN_SEARCH_ALIASES = {
  ahcc: ["ахцц"],
  areds: ["preservision"],
  ashwagandha: ["ashwaganda", "aswagandha", "ашваганда", "ашвагандха"],
  berberine: ["берберин"],
  betaine: ["бетаин", "betaine hcl"],
  biotin: ["биотин"],
  blackmores: ["blackmore", "black mores", "black more", "блэкморс"],
  boric: ["boric acid", "борная"],
  calcium: ["кальци", "калци", "calci"],
  collagen: ["коллаген", "colagen", "kollagen", "коллоген"],
  coq10: ["coenzyme q10", "co q10", "koq10", "коэнзим"],
  creatine: ["creatin", "kreatin", "креатин"],
  curcumin: ["куркумин"],
  echinacea: ["эхинацея", "echinacea purpurea"],
  elderberry: ["бузина", "sambucus"],
  fish: ["загас"],
  folate: ["folic", "folic acid", "фолиевая", "фолат"],
  ginkgo: ["гинкго", "ginko", "ginkgo biloba"],
  ginseng: ["женьшень", "ginzeng"],
  glucosamine: ["глюкозамин", "glucosamin"],
  glutathione: ["глутатион", "glutathion"],
  gummies: ["gummy", "jelly", "гамми"],
  hyaluronic: ["hyaluron", "hyaluronic acid", "гиалари", "гиул", "гиалурон"],
  inositol: ["inofa", "inof", "inosto", "myo inositol", "инозитол", "инозит"],
  iodine: ["iodine", "йод"],
  iron: ["төмөр", "ferrum", "tomor", "tumur"],
  lutein: ["лютеин"],
  lysine: ["лизин"],
  magnesium: ["magni", "магни", "магниум", "magnez", "магнези"],
  melatonin: ["мелатонин", "melatonine"],
  melissa: ["мелисса", "lemon balm"],
  naturebell: ["nature bell", "natures bell", "naturbell"],
  niacin: ["ниацин", "niacinamide"],
  oil: ["тос"],
  omega: ["омега", "omeg"],
  potassium: ["калий", "kalium"],
  probiotic: ["пробиотик", "probiotics", "probiotik", "bacteria", "bakteri", "бактери"],
  protein: ["протеин", "whey"],
  psyllium: ["physil", "psylium"],
  pumpkin: ["pumpkin seed", "тыквенное"],
  quercetin: ["кверцетин"],
  reishi: ["рейши", "reishii"],
  resveratrol: ["ресвератрол"],
  rhodiola: ["родиола", "rodiola"],
  selenium: ["селен", "selen"],
  spirulina: ["спирулина"],
  taurine: ["таурин"],
  tudca: ["tudka", "тудка", "тудца"],
  turmeric: ["curcumin", "куркумин", "куркума"],
  vitamin: ["vit", "витамин", "витамины"],
  zinc: ["цинк", "zink", "цайр"],
};

const REVERSE_LATIN_ALIASES: ReadonlyMap<string, ReadonlyArray<string>> = (() => {
  const map = new Map<string, Array<string>>();

  for (const [canonical, aliases] of Object.entries(LATIN_SEARCH_ALIASES)) {
    const existing = map.get(canonical) ?? [];
    map.set(canonical, [...existing, ...aliases]);

    for (const alias of aliases) {
      const normalized = alias.toLowerCase();
      const reverse = map.get(normalized) ?? [];
      map.set(normalized, [...reverse, canonical]);
    }
  }

  return map;
})();

const QUERY_PHRASE_ALIASES = {
  bcomplex: "b complex",
  "black more": "blackmores",
  blackmore: "blackmores",
  "black mores": "blackmores",
  blackseed: "black seed",
  codliver: "cod liver",
  eveningprimrose: "evening primrose",
  fishoil: "fish oil",
  folicacid: "folate",
  "jarrow formula": "jarrow formulas",
  ltheanine: "l theanine",
  methylb12: "methyl b12",
  methylfolate: "methyl folate",
  milkthistle: "milk thistle",
  naturbell: "naturebell",
  "nature bell": "naturebell",
  "natures bell": "naturebell",
  seamoss: "sea moss",
  метилфолат: "methyl folate",
  фолийн: "folate",
  "фолийн хүчил": "folate",
};

const VITAMIN_LETTER_ALIASES = {
  a: "vitamin a",
  b: "vitamin b",
  c: "vitamin c",
  d: "d3",
  e: "vitamin e",
  k: "k2",
  а: "vitamin a",
  б: "vitamin b",
  д: "d3",
  е: "vitamin e",
  к: "k2",
  с: "vitamin c",
  ц: "vitamin c",
};

const VITAMIN_WORDS = new Set(["vit", "vitamin", "витамин"]);

const CODE_LETTERS = {
  б: "b",
  д: "d",
  к: "k",
  с: "c",
  ц: "c",
};

const SYMPTOM_INGREDIENT_ALIASES = {
  anxiety: ["ashwagandha", "l theanine", "magnesium"],
  constipation: ["psyllium", "fiber", "magnesium citrate"],
  fatigue: ["b complex", "b12", "iron", "coq10", "ashwagandha"],
  hair: ["biotin", "collagen", "zinc"],
  immune: ["zinc", "vitamin c", "probiotic"],
  immunity: ["zinc", "vitamin c", "probiotic", "vitamin d3"],
  insomnia: ["melatonin", "5 htp"],
  joint: ["glucosamine", "collagen", "omega 3"],
  joints: ["glucosamine", "collagen", "omega 3"],
  liver: ["milk thistle", "tudca", "nac", "artichoke"],
  menstrual: ["magnesium", "b6", "iron", "evening primrose"],
  period: ["magnesium", "b6", "iron", "evening primrose"],
  skin: ["collagen", "hyaluronic", "vitamin c"],
  sleep: ["melatonin", "5 htp", "magnesium"],
  stress: ["ashwagandha", "magnesium", "l theanine"],
  tiredness: ["b complex", "b12", "iron", "coq10"],
  арьс: ["collagen", "hyaluronic", "vitamin c"],
  дархлаа: ["zinc", "vitamin c", "probiotic", "vitamin d3"],
  менст: ["magnesium", "b6", "iron", "evening primrose"],
  менструац: ["magnesium", "b6", "iron", "evening primrose"],
  нойр: ["melatonin", "5 htp", "magnesium"],
  нойргүйдэл: ["melatonin", "5 htp", "magnesium"],
  "өтгөн хаталт": ["psyllium", "fiber", "magnesium citrate"],
  стресс: ["ashwagandha", "magnesium", "l theanine"],
  "үе мөч": ["glucosamine", "collagen", "omega 3"],
  үс: ["biotin", "collagen", "zinc"],
  цөс: ["milk thistle", "tudca", "artichoke"],
  элэг: ["milk thistle", "tudca", "nac", "artichoke"],
  ядаргаа: ["b complex", "b12", "iron", "coq10", "ashwagandha"],
};

const CASE_SUFFIXES: ReadonlyArray<string> = [
  "iinhiig",
  "ийнхийг",
  "уудыг",
  "nuud",
  "iig",
  "iin",
  "nii",
  "tai",
  "tei",
  "toi",
  "uud",
  "ийг",
  "ийн",
  "ний",
  "тай",
  "тэй",
  "той",
  "ууд",
  "үүд",
  "aa",
  "ee",
  "ii",
  "oo",
  "аа",
  "ыг",
  "ээ",
  "оо",
];

const CYRILLIC_MAP = new Map<string, string>(Object.entries(CYRILLIC_TO_LATIN));

const LATIN_ALIAS_MAP = new Map<string, ReadonlyArray<string>>(
  Object.entries(LATIN_SEARCH_ALIASES),
);

const VITAMIN_LETTER_MAP = new Map<string, string>(Object.entries(VITAMIN_LETTER_ALIASES));

const CODE_LETTER_MAP = new Map<string, string>(Object.entries(CODE_LETTERS));

const CODE_PAIRS = [
  ["d3", "д3"],
  ["d2", "д2"],
  ["d", "д"],
  ["b12", "б12"],
  ["b6", "б6"],
  ["b1", "б1"],
  ["b2", "б2"],
  ["b3", "б3"],
  ["b5", "б5"],
  ["b7", "б7"],
  ["b9", "б9"],
  ["b", "б"],
  ["k2", "к2"],
  ["k", "к"],
  ["c", "с"],
  ["c", "ц"],
] as const;

const CODE_VARIANT_MAP = (() => {
  const map = new Map<string, Array<string>>();

  for (const [latin, cyrillic] of CODE_PAIRS) {
    map.set(latin, [...(map.get(latin) ?? []), cyrillic]);
    map.set(cyrillic, [...(map.get(cyrillic) ?? []), latin]);
  }

  return map;
})();

const expandCodeVariants = (token: string): ReadonlyArray<string> => [
  token,
  ...(CODE_VARIANT_MAP.get(token) ?? []),
];

export const normalizeSearchText = (value: string | null | undefined) =>
  (value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll(/(?<=\d),(?=\d)/gu, "")
    .replaceAll(/[^\p{L}\p{N}\s]+/gu, " ")
    .replaceAll(/\s+/gu, " ")
    .trim();

export const transliterateCyrillicToLatin = (value: string | null | undefined) =>
  Array.from(normalizeSearchText(value))
    .map((char) => CYRILLIC_MAP.get(char) ?? char)
    .join("");

export const expandLatinAliases = (value: string | null | undefined): ReadonlyArray<string> => {
  const normalized = normalizeSearchText(value);

  return normalized.length === 0
    ? []
    : Array.from(
        new Set(
          normalized.split(" ").flatMap((token) => {
            const direct = LATIN_ALIAS_MAP.get(token) ?? [];
            const reverse = REVERSE_LATIN_ALIASES.get(token) ?? [];

            return [token, ...direct, ...reverse].filter((item) => item.length > 0);
          }),
        ),
      );
};

const phraseAliases = Object.entries(QUERY_PHRASE_ALIASES)
  .toSorted(([a], [b]) => b.length - a.length)
  .map(([phrase, canonical]) => [new RegExp(`(?<=^| )${phrase}(?= |$)`, "gu"), canonical] as const);

const splitCodes = (token: string): ReadonlyArray<string> => {
  const latin = token.replaceAll(
    /[бдксц](?=\d)/gu,
    (letter) => CODE_LETTER_MAP.get(letter) ?? letter,
  );

  return /^(?:[a-z]\d{1,2}){2,}$/u.test(latin)
    ? (latin.match(/[a-z]\d{1,2}/gu) ?? [latin])
    : latin.replace(/^(d3|k2)(\d{3,})$/u, "$1 $2").split(" ");
};

const joinCodeTokens = (tokens: ReadonlyArray<string>): ReadonlyArray<string> => {
  const joined: Array<string> = [];

  for (const token of tokens.flatMap(splitCodes)) {
    const previous = joined.at(-1);

    const _step =
      previous !== undefined && /^\p{L}$/u.test(previous) && /^\d{1,2}$/u.test(token)
        ? (joined[joined.length - 1] = `${CODE_LETTER_MAP.get(previous) ?? previous}${token}`)
        : joined.push(token);
  }

  return joined;
};

const expandVitaminLetters = (tokens: ReadonlyArray<string>): ReadonlyArray<string> => {
  const isVitaminLetter = (index: number) =>
    VITAMIN_LETTER_MAP.has(tokens[index] ?? "") &&
    (tokens.length === 1 ||
      VITAMIN_WORDS.has(tokens[index - 1] ?? "") ||
      VITAMIN_WORDS.has(tokens[index + 1] ?? ""));

  return tokens.flatMap((token, index) =>
    isVitaminLetter(index)
      ? (VITAMIN_LETTER_MAP.get(token) ?? token).split(" ")
      : VITAMIN_WORDS.has(token) && (isVitaminLetter(index - 1) || isVitaminLetter(index + 1))
        ? ["vitamin"]
        : [token],
  );
};

export const searchSpellings = (token: string): ReadonlyArray<string> => {
  const ending =
    token.length >= 5
      ? CASE_SUFFIXES.find((suffix) => token.endsWith(suffix) && token.length - suffix.length >= 2)
      : undefined;

  const forms = ending !== undefined ? [token, token.slice(0, -ending.length)] : [token];

  return Array.from(
    new Set(
      forms.flatMap((form) => {
        const latin = transliterateCyrillicToLatin(form);

        return latin !== form && form.length >= 3 ? [form, latin] : [form];
      }),
    ),
  );
};

export const parseSearchQuery = (query: string) => {
  const phrase = phraseAliases.reduce(
    (text, [pattern, canonical]) => text.replace(pattern, canonical),
    normalizeSearchText(query),
  );

  const tokens = Array.from(
    new Set(expandVitaminLetters(joinCodeTokens(phrase.split(" ").filter(Boolean)))),
  );

  return { phrase: tokens.join(" "), tokens };
};

export const expandSymptomIngredients = (
  value: string | null | undefined,
): ReadonlyArray<string> => {
  const normalized = normalizeSearchText(value);

  return normalized.length === 0
    ? []
    : Array.from(
        new Set(
          Object.entries(SYMPTOM_INGREDIENT_ALIASES).flatMap(([symptom, terms]) =>
            normalized.includes(normalizeSearchText(symptom)) ? terms : [],
          ),
        ),
      );
};

export const expandStoreSearchTerms = (raw: string) => {
  const rawTrimmed = raw.trim().toLowerCase();
  const parsed = parseSearchQuery(raw);
  const symptomTerms = expandSymptomIngredients(parsed.phrase);
  const spellings = parsed.tokens.flatMap((token) => searchSpellings(token));

  const codeVariants = [...parsed.tokens, ...spellings].flatMap((token) =>
    expandCodeVariants(token),
  );

  const rawTokens = rawTrimmed
    .split(/\s+/u)
    .filter((token) => token.length > 0)
    .flatMap((token) => expandCodeVariants(token));

  const expanded = Array.from(
    new Set([
      ...(rawTrimmed.length > 0 ? [rawTrimmed] : []),
      ...rawTokens,
      ...codeVariants,
      ...[
        parsed.phrase,
        ...parsed.tokens,
        ...spellings,
        ...spellings.flatMap((spelling) => expandLatinAliases(spelling)),
        ...symptomTerms,
      ].flatMap((term) => {
        const normalized = normalizeSearchText(term);

        return normalized.length > 0 ? [normalized] : [];
      }),
    ]),
  );

  return {
    raw: rawTrimmed,
    phrase: parsed.phrase,
    terms: expanded.slice(0, 32),
  };
};
