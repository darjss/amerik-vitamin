import type { DeliveryZone } from "@amerik/contracts";

export const UB_DISTRICTS = [
  "Баянгол",
  "Баянзүрх",
  "Сонгинохайрхан",
  "Сүхбаатар",
  "Хан-Уул",
  "Чингэлтэй",
  "Налайх",
  "Багануур",
  "Багахангай",
] as const;

const REMOTE_UB_DISTRICTS = new Set<string>(["Налайх", "Багануур", "Багахангай"]);

export const AIMAGS = [
  "Архангай",
  "Баян-Өлгий",
  "Баянхонгор",
  "Булган",
  "Говь-Алтай",
  "Говьсүмбэр",
  "Дархан-Уул",
  "Дорноговь",
  "Дорнод",
  "Дундговь",
  "Завхан",
  "Орхон",
  "Өвөрхангай",
  "Өмнөговь",
  "Сүхбаатар",
  "Сэлэнгэ",
  "Төв",
  "Увс",
  "Ховд",
  "Хөвсгөл",
  "Хэнтий",
] as const;

export const isRemoteDistrict = (district: string) => REMOTE_UB_DISTRICTS.has(district);

export const resolveDeliveryZone = (region: "ub" | "aimag", district: string): DeliveryZone =>
  region === "aimag" ? "aimag" : isRemoteDistrict(district) ? "red" : "green";

const BANK_LOGOS = {
  qpay: ["qpay", "qpay wallet", "qpay хэтэвч"],
  khaan: ["khan", "khan bank", "хаан банк"],
  xac: ["xac", "xac bank", "хас банк"],
  state: ["state", "state bank", "state bank 3.0", "төрийн банк", "төрийн банк 3.0"],
  tdb: ["tdb", "tdb online", "trade and development bank"],
  socialpay: ["socialpay", "social pay", "голомт", "голомт банк"],
  most: ["most", "most money"],
  nib: ["national investment bank", "nib", "үндэсний хөрөнгө оруулалтын банк"],
  chinggis: ["chinggis", "chinggis khaan bank", "чингис хаан банк"],
  capitron: ["capitron", "capitron bank", "капитрон банк"],
  bogd: ["bogd", "bogd bank", "богд банк"],
  transbank: ["transbank", "trans bank", "тээвэр хөгжлийн банк"],
  mbank: ["mbank", "m bank", "м банк"],
  ard: ["ard", "ard app", "ard апп"],
  toki: ["toki", "toki app"],
  arig: ["arig", "arig bank", "ариг банк"],
  monpay: ["monpay", "мон пэй"],
  hipay: ["hipay"],
  happypay: ["happypay", "happy pay", "happy pay mn"],
  sono: ["sono"],
  payon: ["payon"],
  tino: ["tino"],
};

const BANK_LOGO_ALIASES = new Map(
  Object.entries(BANK_LOGOS).flatMap(([bank, names]) => names.map((name) => [name, bank])),
);

const resolveLocalBankLogo = (name: string, description: string): string | undefined => {
  const bank =
    BANK_LOGO_ALIASES.get(name.trim().toLowerCase()) ??
    BANK_LOGO_ALIASES.get(description.trim().toLowerCase());

  return bank === undefined ? undefined : `/banks/${bank}.webp`;
};

const BANK_BRANDS = [
  {
    pattern: /^(?!.*(?:chinggis|чингис)).*(?:khan|хаан)/iu,
    label: "Хаан банк",
    short: "ХААН",
    color: "#0b8f4a",
  },
  { pattern: /golomt|голомт/iu, label: "Голомт банк", short: "ГОЛ", color: "#1d5bb8" },
  { pattern: /tdb|trade|ххб/iu, label: "ХХБ (TDB)", short: "ХХБ", color: "#0d2c66" },
  { pattern: /state|төрийн/iu, label: "Төрийн банк", short: "ТБ", color: "#7a2b2b" },
  { pattern: /social\s*pay/iu, label: "SocialPay", short: "SP", color: "#2a7de1" },
  { pattern: /monpay|монпэй/iu, label: "MonPay", short: "MP", color: "#5b21b6" },
  { pattern: /xac|хас/iu, label: "ХасБанк", short: "ХАС", color: "#c2410c" },
  { pattern: /m[\s-]?bank|м\s*банк/iu, label: "M Bank", short: "MB", color: "#0f766e" },
  { pattern: /most|мост/iu, label: "Most Money", short: "MM", color: "#0369a1" },
  { pattern: /ard|ард/iu, label: "Ard App", short: "ARD", color: "#be123c" },
  { pattern: /qpay/iu, label: "QPay Wallet", short: "QPay", color: "#1e3a8a" },
];

const fallbackShort = (name: string) =>
  name
    .replaceAll(/[^A-Za-zА-Яа-яӨөҮү0-9]/gu, "")
    .slice(0, 3)
    .toUpperCase() || "БНК";

export const rankQPayApps = (
  urls: ReadonlyArray<{
    readonly name: string;
    readonly description: string;
    readonly link: string;
    readonly logo?: string;
  }>,
) =>
  urls
    .map((entry) => {
      const haystack = `${entry.name} ${entry.description}`;
      const rank = BANK_BRANDS.findIndex((brand) => brand.pattern.test(haystack));
      const matched = BANK_BRANDS[rank];
      const localLogo = resolveLocalBankLogo(entry.name, entry.description);

      return {
        label: matched?.label ?? (entry.description || entry.name),
        short: matched?.short ?? fallbackShort(entry.name),
        color: matched?.color ?? "#334155",
        logo: localLogo ?? (entry.logo && entry.logo.length > 0 ? entry.logo : undefined),
        link: entry.link,
        rank: matched ? rank : BANK_BRANDS.length,
      };
    })
    .toSorted((a, b) => a.rank - b.rank);

export type RankedBankApp = ReturnType<typeof rankQPayApps>[number];
