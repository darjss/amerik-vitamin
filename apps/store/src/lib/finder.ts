export type FinderPriority = "price" | "days" | "perDay";

export const FINDER_TOPICS = [
  {
    slug: "vitamin-d",
    label: "Д3 + К2",
    art: "d3",
    width: 275,
    height: 490,
    question: "Нэг ширхэгт хэдэн IU байх вэ?",
    options: [
      { label: "1,000 эсвэл 2,000 IU", pattern: /-[12]-000-iu/u },
      { label: "5,000 IU", pattern: /-5-000-iu/u },
      { label: "10,000 IU", pattern: /-10-000-iu/u },
      { label: "Мэдэхгүй байна", pattern: /./u },
    ],
  },
  {
    slug: "magnesium",
    label: "Магни",
    art: "glycinate",
    width: 251,
    height: 470,
    question: "Ямар магни хайж байна?",
    options: [
      { label: "Глицинат", pattern: /glycinate/u },
      { label: "Цитрат", pattern: /citrate/u },
      { label: "Хэд хэдэн төрөл нийлсэн", pattern: /complex/u },
      { label: "Малат, таурат, треонат", pattern: /malate|taurate|threonate/u },
      { label: "Мэдэхгүй байна", pattern: /./u },
    ],
  },
  {
    slug: "omega-3",
    label: "Омега-3",
    art: "fish",
    width: 290,
    height: 490,
    question: "Загасны тос уу, криллийн тос уу?",
    options: [
      { label: "Загасны тос", pattern: /fish-oil|ultimate-omega/u },
      { label: "Криллийн тос", pattern: /krill/u },
      { label: "Аль нь ч болно", pattern: /./u },
    ],
  },
  {
    slug: "vitamin-c",
    label: "С аминдэм",
    art: undefined,
    width: 0,
    height: 0,
    question: "Ямар хэлбэртэй нь дээр вэ?",
    options: [
      { label: "Капсул", pattern: /capsules/u },
      { label: "Нунтаг", pattern: /powder/u },
      { label: "Зажилдаг", pattern: /chewable/u },
      { label: "Аль нь ч болно", pattern: /./u },
    ],
  },
  {
    slug: "b12",
    label: "B12",
    art: undefined,
    width: 0,
    height: 0,
    question: "Ямар хэлбэртэй нь дээр вэ?",
    options: [
      { label: "Зажилдаг", pattern: /chewable/u },
      { label: "Залгидаг", pattern: /capsules|\d-tablets/u },
      { label: "Аль нь ч болно", pattern: /./u },
    ],
  },
] as const;

export const FINDER_PRIORITIES: ReadonlyArray<{
  readonly key: FinderPriority;
  readonly label: string;
}> = [
  { key: "price", label: "Хямд үнэ" },
  { key: "days", label: "Удаан хүрэх" },
  { key: "perDay", label: "Өдрийн зардал бага" },
];
