import type { DashboardError } from "@amerik/contracts";
import * as Cause from "effect/Cause";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import type { RpcClientError } from "effect/rpc/RpcClientError";
import * as Schema from "effect/Schema";

import { money } from "./format";

export const Failure = Schema.Struct({
  text: Schema.String,
  action: Schema.Literals(["retry", "login", "back", "none"]),
});

export type Failure = typeof Failure.Type;

export class PageFailure extends Schema.TaggedError<
  PageFailure,
  { readonly brand: unique symbol }
>()("PageFailure", {
  failure: Failure,
}) {}

export type KnownError = DashboardError | RpcClientError | Schema.SchemaError;

const say = (text: string, action: Failure["action"] = "none"): Failure => ({ text, action });

const IMAGE_TEXT = {
  empty: "Зураг хоосон байна. Өөр зураг сонгоно уу.",
  too_large: "Зураг хэт том байна. Жижиг зураг сонгоно уу.",
  unsupported_type: "Энэ төрлийн зураг болохгүй. JPG эсвэл PNG сонгоно уу.",
  invalid_base64: "Зураг гэмтсэн байна. Өөр зураг сонгоно уу.",
} as const;

const ORDER_TEXT = {
  duplicate_line: "Нэг бараа хоёр удаа орсон байна. Нэгийг нь хасна уу.",
  cod_not_allowed: "Энэ захиалгад бэлнээр төлөх боломжгүй. Төлбөрийн хэлбэрийг солино уу.",
  price_override: "Үнийг зөвхөн эзэн өөрчилнө.",
} as const;

const connection = (): Failure =>
  say(
    globalThis.navigator?.onLine === false
      ? "Интернэт алга. Холболтоо шалгаад дахин оролдоно уу."
      : "Серверт холбогдож чадсангүй. Түр хүлээгээд дахин оролдоно уу.",
    "retry",
  );

export const failureOf = (error: KnownError): Failure =>
  Match.valueTags(error, {
    Unauthorized: () => say("Нэвтрэх хугацаа дууссан.", "login"),
    Forbidden: () => say("Үүнийг зөвхөн эзэн хийнэ.", "back"),
    RpcClientError: connection,
    SchemaError: () => say("Хаяг эсвэл мэдээлэл буруу байна.", "back"),
    OrderNotFound: () => say("Ийм захиалга алга.", "back"),
    WrongOrderStatus: () => say("Захиалгын төлөв өөрчлөгдсөн байна. Шинэчилсэн төлвийг харна уу."),
    InvalidOrder: ({ reason }) => say(ORDER_TEXT[reason]),
    ProductUnavailable: () => say("Энэ бараа алга эсвэл архивлагдсан.", "back"),
    DuplicateProduct: () => say("Ийм бараа аль хэдийн бүртгэлтэй байна."),
    DraftNotFound: () => say("Ноорог олдсонгүй. Дахин эхлүүлнэ үү."),
    InvalidImage: ({ reason }) => say(IMAGE_TEXT[reason]),
    InvalidSlug: ({ value }) =>
      say(`"${value}" нэрээр хаяг үүсгэж чадсангүй. Латин үсэг эсвэл тоо оруулна уу.`),
    BatchNotFound: () => say("Ийм ачаа алга.", "back"),
    NothingOpen: () => say("Энэ бараа аль хэдийн тоологдсон байна."),
    CustomerNotFound: () => say("Ийм дугаартай үйлчлүүлэгч алга."),
    CustomerIdNotFound: () => say("Ийм үйлчлүүлэгч алга.", "back"),
    InvalidPackingQuantity: () => say("Тоо захиалгынхтай таарахгүй байна. Тоогоо шалгана уу."),
    IncompletePackingLines: () => say("Бүх барааг шалгаагүй байна. Үлдсэнийг нь шалгана уу."),
    PaymentConflict: () => say("Энэ гүйлгээ өөр төлбөрт бүртгэгдсэн байна."),
    RefundExceedsPaid: ({ paid }) =>
      say(`Буцаах дүн төлснөөс их байна. Хамгийн ихдээ ${money(paid)}.`),
    KhanCreditUnavailable: () => say("Энэ гүйлгээ аль хэдийн холбогдсон байна."),
    InvalidCourierCashAmount: () => say("Мөнгөн дүн буруу байна. Дүнгээ шалгана уу."),
    OrderUnpaidForTu: ({ orderNumber, owed }) =>
      say(`#${orderNumber}: ${money(owed)} төлөгдөөгүй байна. Эхлээд төлбөрөө бүртгэнэ үү.`),
    CodOrderNotAllowedForTu: ({ orderNumber }) =>
      say(`#${orderNumber}: бэлнээр төлөх захиалгыг TU-ээр явуулахгүй. Курьерт өгнө үү.`),
    TuDeliveryUnavailable: () =>
      say("TU хүргэлт хариу өгсөнгүй. Түр хүлээгээд дахин оролдоно уу.", "retry"),
    TuZoneNotConfigured: () => say("TU хүргэлтийн бүсийн дугаар тохируулаагүй байна."),
  });

const UNKNOWN_FAILURE = say("Болсонгүй. Дахин оролдоно уу.", "retry");

export const failureOfCause = (cause: Cause.Cause<KnownError>) =>
  Option.match(Cause.findErrorOption(cause), {
    onNone: () => UNKNOWN_FAILURE,
    onSome: failureOf,
  });
