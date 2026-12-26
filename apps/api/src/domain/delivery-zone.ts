import { DeliveryZone } from "@amerik/contracts";
import type { schema } from "@amerik/db";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const AIMAG_KEYWORDS = [
  "аймаг",
  "замын унаа",
  "дархан",
  "эрдэнэт",
  "орхон",
  "сэлэнгэ",
  "хөвсгөл",
  "завхан",
  "увс",
  "ховд",
  "баян-өлгий",
  "архангай",
  "өвөрхангай",
  "баянхонгор",
  "говь-алтай",
  "дорноговь",
  "дорнод",
  "дундговь",
  "говьсүмбэр",
  "хэнтий",
  "өмнөговь",
  "сүхбаатар аймаг",
  "булган",
  "aimag",
  "darkhan",
  "erdenet",
  "orkhon",
  "selenge",
  "khovd",
  "dornod",
  "dornogovi",
  "umnugovi",
];

const UNSERVED_KEYWORDS = [
  "зуслан",
  "багануур",
  "багахангай",
  "налайх",
  "гачуурт",
  "шаргаморьт",
  "шарга морьт",
  "бэлх",
  "сэлх",
  "өлзийт",
  "биокомбинат",
  "шувуун фабрик",
  "эмээлт",
  "тэрэлж",
  "зуунмод",
  "хөшигийн",
  "zuslan",
  "baganuur",
  "bagakhangai",
  "nalaikh",
  "nalaih",
  "gachuurt",
  "sharga morit",
  "belkh",
  "belh",
  "selkh",
  "selh",
  "olziit",
  "ulziit",
  "emeelt",
  "terelj",
  "zuunmod",
];

const RED_ZONE_KEYWORDS = [...UNSERVED_KEYWORDS, "толгойт", "жаргалант", "tolgoit"];

const GREEN_ZONE_KEYWORDS = [
  "сүхбаатар дүүрэг",
  "сбд",
  "чингэлтэй",
  "чд",
  "баянгол",
  "бгд",
  "1-р хороолол",
  "3-р хороолол",
  "4-р хороолол",
  "11-р хороолол",
  "12-р хороолол",
  "13-р хороолол",
  "сансар",
  "багшийн дээд",
  "уид",
  "цирк",
  "төв талбай",
  "sukhbaatar",
  "chingeltei",
  "bayangol",
  "sansar",
];

const YELLOW_ZONE_KEYWORDS = [
  "яармаг",
  "нисэх",
  "зайсан",
  "дамбадаржаа",
  "дарь-эх",
  "7 буудал",
  "5 шар",
  "хархорин",
  "баянхошуу",
  "10-р хороолол",
  "ботаник",
  "офицер",
  "амгалан",
  "хан-уул",
  "худ",
  "сонгинохайрхан",
  "схд",
  "баянзүрх",
  "бзд",
  "yarmag",
  "nisekh",
  "zaisan",
  "khan-uul",
  "bayanzurkh",
  "songinokhairkhan",
];

const CASE_ENDINGS =
  "гийн|ийн|ын|ний|ны|ий|ы|ийг|ыг|нд|ад|эд|од|өд|д|т|аас|ээс|оос|өөс|руу|рүү|iin|yn|nd|ad|ed|od|d|t|aas|ees|oos|ruu";

const SHORTEST_INFLECTED_KEYWORD = 4;

const mentions = (address: string, keywords: ReadonlyArray<string>) => {
  const words = keywords.map((word) =>
    word.length < SHORTEST_INFLECTED_KEYWORD ? word : `${word}(?:${CASE_ENDINGS})?`,
  );

  return new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${words.join("|")})(?![\p{L}\p{N}])`, "u").test(
    address.toLowerCase(),
  );
};

export const classifyDeliveryZone = (address: string, aimagName?: string | null): DeliveryZone => {
  const contains = (keywords: ReadonlyArray<string>) => mentions(address, keywords);

  return Match.value(address).pipe(
    Match.withReturnType<DeliveryZone>(),
    Match.when(
      () => Boolean(aimagName?.trim()) || contains(AIMAG_KEYWORDS),
      () => "aimag",
    ),
    Match.when(
      () => contains(RED_ZONE_KEYWORDS),
      () => "red",
    ),
    Match.when(
      () => contains(YELLOW_ZONE_KEYWORDS),
      () => "yellow",
    ),
    Match.when(
      () => contains(GREEN_ZONE_KEYWORDS),
      () => "green",
    ),
    Match.orElse(() => "yellow"),
  );
};

export const deliveryZoneOf = (
  order: Pick<typeof schema.orders.$inferSelect, "deliveryZone" | "address" | "aimagName">,
) =>
  Option.getOrElse(Schema.decodeUnknownOption(DeliveryZone)(order.deliveryZone), () =>
    classifyDeliveryZone(order.address ?? "", order.aimagName),
  );

export const isUnservedAddress = (address: string) =>
  classifyDeliveryZone(address) === "red" && mentions(address, UNSERVED_KEYWORDS);
