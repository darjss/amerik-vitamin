import { withoutAddressNote } from "@amerik/contracts";

const PHONE = /^[6-9]\d{7}$/u;

const COUNTRYSIDE =
  /(?:аймаг|дархан|эрдэнэт|орон нутаг|хөдөө|замын унаа|драгон|автобус(?!(?:ны)?\s*(?:буу|зогс|урд|хойд|ард|эсрэг|хажуу))|хот хоорондын|aimag|darhan|darkhan|erdenet|oron nutag|huduu|hodoo|dragon|(?<!\p{L})сум(?:ын|анд)?(?!\p{L})|\bsum\b)/iu;

const COMPLEX_NUMBERS =
  /(?:(?:хүннү|hunnu)\s*2222|(?<!\d)\d{1,2}\s*-?\s*(?:р|r)?\s*(?:хороолол|хороо|horoolol|horoo)(?![\p{L}\p{N}]))/giu;

const ADDRESS_DETAIL =
  /(?:байр|тоот|орц|давхар|гудамж|хашаа|тоотын|bair|toot|orts|davhar|gudamj|hashaa|apt|door|block|блок|дэлгүүр|delguur|маркет|market|оффис|office|тауэр|tower|төв|tuv|буудал|buudal|эмнэлэг|emneleg|сургууль|surguuli|цэцэрлэг|tsetserleg|яам|yaam|ажил|ajil|үүд|uud|хаалга|haalga|ресепшн|reception|харуул|haruul|жижүүр|jijuur|банк|bank|үлдээ|uldee|залга|zalga|байр\s*тоот\s*байхгүй|bair\s*toot\s*baihgui|\d)/iu;

const AFFIRMATIVE =
  /^(?:(?:за|заа|za|zaa|тэгье|tegye|tegii|яг|yag|тийм|тийм\s*ээ|tiim|tiimee|ок|ok|болно|bolno|авъя|авья|avya|авна|avna|зөв|zuv|захиал(?:ъя|ья|на)|zahial(?:ya|na)|явуулаарай)(?:[\s,.!]+|$))+$/u;

const THUMBS_UP = /👍[\p{Emoji_Modifier}\uFE0F]*/gu;

const withoutCountryCode = (digits: string) =>
  digits.length === 11 && digits.startsWith("976") ? digits.slice(3) : digits;

const withoutLeadingZero = (digits: string) =>
  digits.length === 9 && digits.startsWith("0") ? digits.slice(1) : digits;

export const normalizePhone = (raw: string) =>
  withoutLeadingZero(withoutCountryCode(raw.replaceAll(/\D/gu, "")));

export const isPhone = (phone: string) => PHONE.test(phone);

export const isCountrysideAddress = (address: string) =>
  COUNTRYSIDE.test(withoutAddressNote(address));

export const markCountryside = (address: string) =>
  isCountrysideAddress(address)
    ? address
    : address.replace(withoutAddressNote(address), (place) => `${place} (орон нутаг)`);

export const isIncompleteUbAddress = (address: string) =>
  !isCountrysideAddress(address) &&
  !ADDRESS_DETAIL.test(address.replaceAll(COMPLEX_NUMBERS, " ").trim());

export const isAffirmativeConfirm = (text: string) => {
  const trimmed = text.replaceAll(THUMBS_UP, " за ").trim();

  const cleaned = trimmed
    .toLowerCase()
    .replace(/[.!,~😊🙏]+$/u, "")
    .trim();

  return (
    trimmed.length > 0 && trimmed.length <= 30 && cleaned.length > 0 && AFFIRMATIVE.test(cleaned)
  );
};

const normalizeAddress = (text: string) =>
  text
    .toLowerCase()
    .replaceAll(/[-–—/.,;:()№#]+/gu, " ")
    .replaceAll(/(\d)\s+([рp])(?![\p{L}\p{N}])/giu, "$1$2")
    .replaceAll(/\s+/gu, " ")
    .trim();

const digitGroups = (text: string) => text.match(/\d+/gu) ?? [];

export const customerWrotePhone = (phone: string, texts: ReadonlyArray<string>) =>
  texts.some((text) => text.replaceAll(/\D/gu, "").includes(phone));

export const customerWroteAddress = (address: string, texts: ReadonlyArray<string>) => {
  const written = normalizeAddress(texts.join(" "));
  const writtenDigits = new Set(digitGroups(written));
  const digits = digitGroups(address);

  const words = normalizeAddress(address)
    .split(" ")
    .filter((word) => word.length >= 3 && !/^\d+$/u.test(word));

  const matched = words.filter(
    (word) => written.includes(word) || written.includes(word.slice(0, -1)),
  );

  const wordsMatch = words.length === 0 ? digits.length > 0 : matched.length / words.length >= 0.6;

  return digits.every((group) => writtenDigits.has(group)) && wordsMatch;
};
