import { money } from "@amerik/sdk/format";
import * as Cause from "effect/Cause";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import type { RpcClientError } from "effect/rpc/RpcClientError";
import type { SchemaError } from "effect/Schema";

import type { StoreError, StoreFailure } from "../lib/store-failure";

const describe = (
  tag: StoreFailure["tag"],
  text: string,
  action: StoreFailure["action"],
): StoreFailure => ({ tag, text, action });

const serverDown = () =>
  describe("ServerDown", "Манай талд саатал гарлаа. Түр хүлээгээд дахин оролдоно уу.", {
    kind: "retry",
  });

const describeError = Match.typeTags<StoreError | SchemaError | RpcClientError, StoreFailure>()({
  ProductUnavailable: ({ _tag, productId }) =>
    describe(_tag, "Сонгосон бараа одоо зарагдахгүй байна.", { kind: "removeLine", productId }),
  InsufficientStock: ({ _tag, productId, nameMn, available }) =>
    available > 0
      ? describe(_tag, `${nameMn} зөвхөн ${available} ш үлдсэн байна.`, {
          kind: "setQuantity",
          productId,
          quantity: available,
        })
      : describe(_tag, `${nameMn} дууссан байна.`, { kind: "removeLine", productId }),
  PriceChanged: ({ _tag, total }) =>
    describe(
      _tag,
      `Үнэ өөрчлөгдсөн байна. Нийт дүн ${money(total)} боллоо. Зөвшөөрвөл дахин дарна уу.`,
      { kind: "acceptPrice" },
    ),
  InvalidOrder: ({ _tag }) =>
    describe(_tag, "Захиалгын мэдээлэл буруу байна. Сагсаа шалгана уу.", { kind: "fixInput" }),
  PaymentLinkNotFound: ({ _tag }) =>
    describe(_tag, "Төлбөрийн холбоос олдсонгүй", { kind: "contact" }),
  PaymentLinkExpired: ({ _tag, paid }) =>
    paid > 0
      ? describe(_tag, "Энэ захиалгад төлбөр орсон байна", { kind: "contact" })
      : describe(_tag, "Төлбөрийн хугацаа дууссан", { kind: "shop" }),
  OrderAlreadySettled: ({ _tag }) =>
    describe(_tag, "Энэ захиалгад төлөх зүйл алга.", { kind: "viewOrder" }),
  WrongOrderStatus: ({ _tag }) =>
    describe(_tag, "Энэ захиалгыг QPay-ээр төлөх боломжгүй болсон.", { kind: "contact" }),
  TrackingNotFound: ({ _tag }) =>
    describe(_tag, "Захиалгын холбоос хүчингүй байна", { kind: "contact" }),
  TooManyTries: ({ _tag }) =>
    describe(_tag, "Олон удаа оролдлоо. Нэг минутын дараа дахин оролдоорой.", { kind: "retry" }),
  QPayUnavailable: ({ _tag }) =>
    describe(_tag, "QPay түр ажиллахгүй байна.", { kind: "payByTransfer" }),
  SchemaError: () => describe("InvalidInput", "Мэдээллээ зөв бөглөнө үү.", { kind: "fixInput" }),
  RpcClientError: serverDown,
});

export const describeFailure = (
  cause: Cause.Cause<StoreError | SchemaError | RpcClientError>,
): StoreFailure => {
  const failure = Option.match(Cause.findErrorOption(cause), {
    onNone: serverDown,
    onSome: describeError,
  });

  const _logged =
    failure.tag === "ServerDown"
      ? console.error("The store API did not answer", Cause.pretty(cause))
      : undefined;

  return failure;
};
