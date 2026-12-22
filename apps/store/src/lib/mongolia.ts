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

export type RankedBankApp = {
  readonly name: string;
  readonly label: string;
  readonly short: string;
  readonly color: string;
  readonly logo: string | undefined;
  readonly link: string;
  readonly hero: boolean;
  readonly rank: number;
};

type BankLogoId =
  | "ard"
  | "arig"
  | "bogd"
  | "capitron"
  | "chinggis"
  | "happypay"
  | "hipay"
  | "khaan"
  | "mbank"
  | "monpay"
  | "most"
  | "nib"
  | "payon"
  | "qpay"
  | "socialpay"
  | "sono"
  | "state"
  | "tdb"
  | "tino"
  | "toki"
  | "transbank"
  | "xac";

const BANK_LOGO_ALIASES = new Map<string, BankLogoId>([
  ["qpay", "qpay"],
  ["qpay wallet", "qpay"],
  ["qpay хэтэвч", "qpay"],
  ["khan", "khaan"],
  ["khan bank", "khaan"],
  ["хаан банк", "khaan"],
  ["xac", "xac"],
  ["xac bank", "xac"],
  ["хас банк", "xac"],
  ["state", "state"],
  ["state bank", "state"],
  ["state bank 3.0", "state"],
  ["төрийн банк", "state"],
  ["төрийн банк 3.0", "state"],
  ["tdb", "tdb"],
  ["tdb online", "tdb"],
  ["trade and development bank", "tdb"],
  ["socialpay", "socialpay"],
  ["social pay", "socialpay"],
  ["голомт", "socialpay"],
  ["голомт банк", "socialpay"],
  ["most", "most"],
  ["most money", "most"],
  ["national investment bank", "nib"],
  ["nib", "nib"],
  ["үндэсний хөрөнгө оруулалтын банк", "nib"],
  ["chinggis", "chinggis"],
  ["chinggis khaan bank", "chinggis"],
  ["чингис хаан банк", "chinggis"],
  ["capitron", "capitron"],
  ["capitron bank", "capitron"],
  ["капитрон банк", "capitron"],
  ["bogd", "bogd"],
  ["bogd bank", "bogd"],
  ["богд банк", "bogd"],
  ["transbank", "transbank"],
  ["trans bank", "transbank"],
  ["тээвэр хөгжлийн банк", "transbank"],
  ["mbank", "mbank"],
  ["m bank", "mbank"],
  ["м банк", "mbank"],
  ["ard", "ard"],
  ["ard app", "ard"],
  ["ард апп", "ard"],
  ["toki", "toki"],
  ["toki app", "toki"],
  ["arig", "arig"],
  ["arig bank", "arig"],
  ["ариг банк", "arig"],
  ["monpay", "monpay"],
  ["мон пэй", "monpay"],
  ["hipay", "hipay"],
  ["happypay", "happypay"],
  ["happy pay", "happypay"],
  ["happy pay mn", "happypay"],
  ["sono", "sono"],
  ["payon", "payon"],
  ["tino", "tino"],
]);

const resolveLocalBankLogo = (name: string, description: string): string | undefined => {
  const bank =
    BANK_LOGO_ALIASES.get(name.trim().toLowerCase()) ??
    BANK_LOGO_ALIASES.get(description.trim().toLowerCase());

  return bank === undefined ? undefined : bank === "nib" ? "/banks/nib.jpeg" : `/banks/${bank}.png`;
};

type BankBrandMeta = {
  readonly pattern: RegExp;
  readonly label: string;
  readonly short: string;
  readonly color: string;
  readonly hero: boolean;
  readonly rank: number;
};

const BANK_BRANDS: ReadonlyArray<BankBrandMeta> = [
  {
    pattern: /khan|хаан/iu,
    label: "Хаан банк",
    short: "ХААН",
    color: "#0b8f4a",
    hero: true,
    rank: 1,
  },
  {
    pattern: /golomt|голомт/iu,
    label: "Голомт банк",
    short: "ГОЛ",
    color: "#1d5bb8",
    hero: false,
    rank: 2,
  },
  {
    pattern: /tdb|trade|ххб/iu,
    label: "ХХБ (TDB)",
    short: "ХХБ",
    color: "#0d2c66",
    hero: false,
    rank: 3,
  },
  {
    pattern: /state|төрийн/iu,
    label: "Төрийн банк",
    short: "ТБ",
    color: "#7a2b2b",
    hero: false,
    rank: 4,
  },
  {
    pattern: /social\s*pay/iu,
    label: "SocialPay",
    short: "SP",
    color: "#2a7de1",
    hero: false,
    rank: 5,
  },
  {
    pattern: /monpay|монпэй/iu,
    label: "MonPay",
    short: "MP",
    color: "#5b21b6",
    hero: false,
    rank: 6,
  },
  {
    pattern: /xac|хас/iu,
    label: "ХасБанк",
    short: "ХАС",
    color: "#c2410c",
    hero: false,
    rank: 7,
  },
  {
    pattern: /m[\s-]?bank|м\s*банк/iu,
    label: "M Bank",
    short: "MB",
    color: "#0f766e",
    hero: false,
    rank: 8,
  },
  {
    pattern: /most|мост/iu,
    label: "Most Money",
    short: "MM",
    color: "#0369a1",
    hero: false,
    rank: 9,
  },
  {
    pattern: /ard|ард/iu,
    label: "Ard App",
    short: "ARD",
    color: "#be123c",
    hero: false,
    rank: 10,
  },
  {
    pattern: /qpay/iu,
    label: "QPay Wallet",
    short: "QPay",
    color: "#1e3a8a",
    hero: false,
    rank: 11,
  },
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
): ReadonlyArray<RankedBankApp> =>
  urls
    .map((entry, index) => {
      const haystack = `${entry.name} ${entry.description}`;
      const matched = BANK_BRANDS.find((brand) => brand.pattern.test(haystack));
      const localLogo = resolveLocalBankLogo(entry.name, entry.description);

      return {
        name: entry.name,
        label: matched?.label ?? (entry.description || entry.name),
        short: matched?.short ?? fallbackShort(entry.name),
        color: matched?.color ?? "#334155",
        logo: localLogo ?? (entry.logo && entry.logo.length > 0 ? entry.logo : undefined),
        link: entry.link,
        hero: matched?.hero ?? false,
        rank: matched?.rank ?? 50 + index,
      };
    })
    .toSorted((a, b) => a.rank - b.rank);
