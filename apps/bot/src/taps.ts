import { ProductId } from "@amerik/contracts";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { Chat } from "./chat-memory";
import {
  askMom,
  confirmOrder,
  editBasket,
  findProduct,
  getChat,
  saveBasket,
  say,
  sendSummary,
  soldOut,
} from "./checkout";
import {
  ASK_PRODUCT,
  CART_EMPTY,
  deliveryInfo,
  EDIT_PROMPT,
  NEEDS_DELIVERY,
  pickedProduct,
  productTitle,
} from "./copy";
import { deliver } from "./deliver";
import type { Cause } from "./deliver";
import { sendProducts } from "./products";
import { Outgoing } from "./zernio";

const isProductId = Schema.is(ProductId);

const pickProduct = Effect.fn("bot.pickProduct")(function* pickProduct(
  productId: ProductId,
  cause: Cause,
) {
  const product = yield* findProduct(productId);
  const { basket } = yield* getChat();
  const others = basket.lines.filter((line) => line.productId !== productId);
  const existing = basket.lines.find((line) => line.productId === productId);

  yield* Option.match(
    Option.filter(product, (found) => !soldOut(found)),
    {
      onNone: () =>
        askMom(
          {
            reason: "Сонгосон бараа дууссан эсвэл каталогид алга",
            note: product.pipe(
              Option.map(productTitle),
              Option.getOrElse(() => productId),
            ),
          },
          cause,
        ),
      onSome: (found) =>
        saveBasket({
          ...basket,
          quotedTotal: null,
          lines: [...others, existing ?? { productId, quantity: 1 }],
        }).pipe(Effect.andThen(sendSummary(cause, pickedProduct(found)))),
    },
  );
});

const startFromAd = Effect.fn("bot.startFromAd")(function* startFromAd(
  payload: string,
  cause: Cause,
) {
  const { memory } = yield* Chat;
  const advertised = memory.get("advertised") ?? [];
  const [only] = advertised;

  yield* only === undefined
    ? say(ASK_PRODUCT, cause)
    : payload === "ice:order" && advertised.length === 1
      ? pickProduct(only, cause)
      : sendProducts(advertised, cause);
});

export const handleTap = Effect.fn("bot.handleTap")(function* handleTap(
  payload: string,
  cause: Cause,
) {
  const [action = "", ...rest] = payload.split(":");
  const argument = rest.join(":");
  const unknownButton = askMom({ reason: "Танигдаагүй товч дарсан", note: payload }, cause);

  yield* Match.value(action).pipe(
    Match.when("order_confirm", () => confirmOrder(argument, cause)),
    Match.when("order_product", () =>
      isProductId(argument) ? pickProduct(argument, cause) : unknownButton,
    ),
    Match.when("order_edit", () =>
      deliver(
        Outgoing.Text({
          text: EDIT_PROMPT,
          quickReplies: [
            { title: "📍 Хаяг солих", payload: `delivery_change:${argument}` },
            { title: "🗑 Сагс хоослох", payload: `cart_clear:${argument}` },
          ],
        }),
        cause,
      ),
    ),
    Match.when("delivery_change", () =>
      editBasket(
        {
          summaryKey: argument,
          changes: { phone: null, address: null },
          reply: NEEDS_DELIVERY,
        },
        cause,
      ),
    ),
    Match.when("cart_clear", () =>
      editBasket({ summaryKey: argument, changes: { lines: [] }, reply: CART_EMPTY }, cause),
    ),
    Match.when("ice", () =>
      argument === "delivery"
        ? getChat().pipe(Effect.flatMap(({ deliveryFee }) => say(deliveryInfo(deliveryFee), cause)))
        : startFromAd(payload, cause),
    ),
    Match.orElse(() => unknownButton),
  );
});
