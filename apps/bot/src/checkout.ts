import { ChatOperationId } from "@amerik/contracts";
import type {
  ChatOrder,
  ChatOrderChanged,
  ChatView,
  OrderId,
  OrderStatus,
  PaymentTerms,
  ProductDetail,
  ProductId,
} from "@amerik/contracts";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import * as Option from "effect/Option";

import { BotSettings } from "./settings";
import { Chat } from "./chat-memory";
import {
  ADDRESS_UNSERVED,
  CART_CHANGED,
  CART_EMPTY,
  CONFIRM_PROMPT,
  confirmSummary,
  HANDOFF,
  NEEDS_ADDRESS,
  NEEDS_APT,
  NEEDS_DELIVERY,
  NEEDS_PHONE,
  orderCreated,
  orderStatusLine,
  productTitle,
  SOLD_OUT,
  STOREPAY_LINK,
} from "./copy";
import { isCountrysideAddress, isIncompleteUbAddress } from "./customer-text";
import { deliver, step, tellMom, unanswering } from "./deliver";
import type { Cause } from "./deliver";
import { Shop } from "./shop";
import { Outgoing } from "./zernio";

type Order = typeof ChatOrder.Type;

type Basket = (typeof ChatView.Type)["basket"];

const OPEN_STATUSES: ReadonlySet<OrderStatus> = new Set(["new", "paid", "ready_to_pack"]);

export const isOpen = ({ status }: Pick<Order, "status">) => OPEN_STATUSES.has(status);

export const say = (text: string, cause: Cause) => deliver(Outgoing.Text({ text }), cause);

export const sayEach = (texts: ReadonlyArray<string>, cause: Cause) =>
  Effect.forEach(
    texts,
    (text, index) =>
      say(text, index === texts.length - 1 ? cause : unanswering(step(cause, `part-${index + 1}`))),
    { discard: true },
  );

export const askMom = Effect.fn("bot.askMom")(function* askMom(
  { reason, note }: { readonly reason: string; readonly note: string },
  cause: Cause,
) {
  const { pickupText } = yield* BotSettings;

  const text = Match.value(reason).pipe(
    Match.when("pickup", () => pickupText ?? HANDOFF),
    Match.when("storepay_insist", () => STOREPAY_LINK),
    Match.orElse(() => HANDOFF),
  );

  const { operationId } = step(cause, "mom");
  const request = [reason, note].filter(Boolean).join("\n");
  yield* tellMom(operationId, request);
  yield* (yield* Chat).awaitMom({ operationId, note: request });
  const outcome = yield* say(text, step(cause, "text"));

  return { outcome, text };
});

const shortHash = (text: string) =>
  Effect.promise(() => crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))).pipe(
    Effect.map((digest) => Buffer.from(digest).toString("hex").slice(0, 12)),
  );

const basketHash = ({ lines, phone, address, quotedTotal }: Basket) =>
  shortHash(
    JSON.stringify([
      lines.map(({ productId, quantity }) => [productId, quantity]),
      phone,
      address,
      quotedTotal,
    ]),
  );

export const getChat = Effect.fn("bot.getChat")(function* getChat() {
  const shop = yield* Shop;
  const { chatId } = yield* (yield* Chat).thread;

  return yield* shop.getChat({ chatId }).pipe(Effect.catchTags({ ChatNotFound: Effect.die }));
});

export const saveBasket = Effect.fn("bot.saveBasket")(function* saveBasket(basket: Basket) {
  const shop = yield* Shop;
  const { chatId } = yield* (yield* Chat).thread;

  yield* shop
    .saveChatBasket({ chatId, ...basket })
    .pipe(Effect.catchTags({ ChatNotFound: Effect.die }));
});

export const findProduct = Effect.fn("bot.findProduct")(function* findProduct(
  productId: ProductId,
) {
  const shop = yield* Shop;

  return yield* shop.getProduct({ productId }).pipe(
    Effect.map((product) =>
      product.active && product.archivedAt === null ? Option.some(product) : Option.none(),
    ),
    Effect.catchTags({ ProductUnavailable: () => Effect.succeedNone }),
  );
});

export const soldOut = ({ stock }: Pick<ProductDetail, "stock">) => stock !== null && stock <= 0;

const missingDetail = ({ lines, phone, address }: Basket) =>
  Match.value({ lines: lines.length, noPhone: phone === null, noAddress: address === null }).pipe(
    Match.when({ lines: 0 }, () => CART_EMPTY),
    Match.when({ noPhone: true, noAddress: true }, () => NEEDS_DELIVERY),
    Match.when({ noPhone: true }, () => NEEDS_PHONE),
    Match.when({ noAddress: true }, () => NEEDS_ADDRESS),
    Match.when(
      () => isIncompleteUbAddress(address ?? ""),
      () => NEEDS_APT,
    ),
    Match.orElse(() => undefined),
  );

export const isBasketReady = (basket: Basket) => missingDetail(basket) === undefined;

const warnUnserved = Effect.fn("bot.warnUnserved")(function* warnUnserved(
  address: string,
  { operationId }: Cause,
) {
  const { memory } = yield* Chat;
  const warned = memory.get("warned");

  const isKnown = warned?.address === address && warned.operationId !== operationId;
  memory.put("warned", isKnown ? warned : { address, operationId });

  return isKnown ? undefined : ADDRESS_UNSERVED;
});

const priceBasket = Effect.fn("bot.priceBasket")(function* priceBasket({ lines }: Basket) {
  const found = yield* Effect.forEach(
    lines,
    ({ productId, quantity }) =>
      Effect.map(findProduct(productId), (product) => ({ productId, quantity, product })),
    { concurrency: 4 },
  );

  return found.map(({ productId, quantity, product }) => {
    const available = Option.match(product, {
      onNone: () => 0,
      onSome: ({ stock }) => Math.min(quantity, Math.max(0, stock ?? quantity)),
    });

    const { name, brand, price } = Option.getOrElse(product, () => ({
      name: "Бараа",
      brand: "",
      price: 0,
    }));

    return { productId, quantity, available, name, brand, unitPrice: price };
  });
});

export const sendSummary = Effect.fn("bot.sendSummary")(function* sendSummary(
  cause: Cause,
  picked = "",
) {
  const { basket, deliveryFee, isAddressUnserved } = yield* getChat();
  const priced = yield* priceBasket(basket);
  const short = priced.filter(({ available, quantity }) => available < quantity);

  const lines = priced.flatMap(({ productId, available }) =>
    available > 0 ? [{ productId, quantity: available }] : [],
  );

  const total = priced.reduce(
    (sum, { available, unitPrice }) => sum + available * unitPrice,
    deliveryFee,
  );

  const quoted = { ...basket, lines, quotedTotal: lines.length === 0 ? null : total };
  yield* saveBasket(quoted);

  yield* say(
    [
      ...short.map((line) =>
        line.available === 0
          ? `${productTitle(line)} — ${SOLD_OUT}`
          : `${productTitle(line)} — ${line.available} ширхэг үлдсэн`,
      ),
      CART_CHANGED,
    ].join("\n"),
    unanswering(step(cause, "short")),
  ).pipe(Effect.when(Effect.succeed(short.length > 0)));

  const { phone, address } = quoted;

  const missing =
    missingDetail(quoted) ??
    (address !== null && isAddressUnserved && !isCountrysideAddress(address)
      ? yield* warnUnserved(address, cause)
      : undefined);

  return yield* missing !== undefined || phone === null || address === null
    ? say(`${picked}${missing ?? NEEDS_DELIVERY}`, step(cause, "need")).pipe(
        Effect.as(missing ?? NEEDS_DELIVERY),
      )
    : Effect.gen(function* summarize() {
        const text = confirmSummary({
          lines: priced.flatMap((line) =>
            line.available > 0 ? [{ ...line, quantity: line.available }] : [],
          ),
          deliveryFee,
          total,
          phone,
          address,
        });

        const key = `${yield* basketHash(quoted)}:${yield* shortHash(cause.operationId)}`;
        const { chatId } = yield* (yield* Chat).thread;

        yield* say(text, unanswering(step(cause, "summary")));
        yield* deliver(
          Outgoing.Text({
            text: CONFIRM_PROMPT,
            buttons: [
              { title: "✅ Захиалах", payload: `order_confirm:${key}` },
              { title: "✏️ Засах", payload: `order_edit:${key}` },
            ],
          }),
          {
            operationId: ChatOperationId.make(`${chatId}:prompt:${key}`),
            answersId: cause.answersId,
          },
        );

        return text;
      });
});

export const payUrlFor = Effect.fn("bot.payUrlFor")(function* payUrlFor(orderId: OrderId) {
  const shop = yield* Shop;
  const { storeUrl } = yield* BotSettings;
  const { chatId } = yield* (yield* Chat).thread;

  const { code } = yield* shop
    .createChatPaymentLink({ chatId, orderId })
    .pipe(Effect.catchTags({ OrderNotFound: Effect.die }));

  return `${storeUrl}/pay/${code}`;
});

const prepayUrl = (order: Order) =>
  order.terms === "prepay" ? payUrlFor(order.id) : Effect.succeed(undefined);

export const listOrders = Effect.fn("bot.listOrders")(function* listOrders() {
  const shop = yield* Shop;
  const { chatId } = yield* (yield* Chat).thread;

  return yield* shop.listChatOrders({ chatId });
});

const sayOrder = Effect.fn("bot.sayOrder")(function* sayOrder(orderId: OrderId, cause: Cause) {
  const shop = yield* Shop;

  const order = yield* Effect.fromNullishOr(
    (yield* listOrders()).find(({ id }) => id === orderId),
  ).pipe(Effect.orDie);

  const texts =
    order.status === "new"
      ? orderCreated(order, yield* shop.storeConfig(), yield* prepayUrl(order))
      : [orderStatusLine(order)];

  yield* sayEach(texts, step(cause, "placed"));
  (yield* Chat).memory.forget("advertised");
});

const keepAvailable = Effect.fn("bot.keepAvailable")(function* keepAvailable(
  basket: Basket,
  short: ChatOrderChanged["short"],
) {
  const available = new Map(short.map((line) => [line.productId, line.available]));

  yield* saveBasket({
    ...basket,
    quotedTotal: null,
    lines: basket.lines.flatMap(({ productId, quantity }) => {
      const left = available.get(productId) ?? quantity;

      return left > 0 ? [{ productId, quantity: left }] : [];
    }),
  });
});

const changedSummary = Effect.fn("bot.changedSummary")(function* changedSummary(cause: Cause) {
  yield* say(CART_CHANGED, unanswering(step(cause, "changed")));
  yield* sendSummary(step(cause, "again"));
});

export const editBasket = Effect.fn("bot.editBasket")(function* editBasket(
  {
    summaryKey,
    changes,
    reply,
  }: {
    readonly summaryKey: string;
    readonly changes: Partial<Basket>;
    readonly reply: string;
  },
  cause: Cause,
) {
  const { basket } = yield* getChat();
  const [hash] = summaryKey.split(":");

  yield* (yield* basketHash(basket)) === hash
    ? saveBasket({ ...basket, ...changes, quotedTotal: null }).pipe(
        Effect.andThen(say(reply, cause)),
      )
    : changedSummary(cause);
});

const sayMissing = Effect.fn("bot.sayMissing")(function* sayMissing(basket: Basket, cause: Cause) {
  const placed = (yield* listOrders()).find(isOpen);

  yield* say(
    basket.lines.length === 0 && placed !== undefined
      ? orderStatusLine(placed)
      : (missingDetail(basket) ?? CART_EMPTY),
    cause,
  );
});

export const confirmOrder = Effect.fn("bot.confirmOrder")(function* confirmOrder(
  summaryKey: string,
  cause: Cause,
) {
  const shop = yield* Shop;
  const { chatId, basket } = yield* Effect.map(getChat(), (chat) => ({ ...chat, chatId: chat.id }));
  const [hash = "", nonce = ""] = summaryKey.split(":");
  const isCurrent = basket.lines.length === 0 || (yield* basketHash(basket)) === hash;

  const place = (terms: PaymentTerms) =>
    shop.placeChatOrder({
      chatId,
      operationId: ChatOperationId.make(`${chatId}:order:${nonce}`),
      closedBy: "bot",
      agreedTotal: basket.quotedTotal ?? 0,
      terms,
      fulfillment: "courier",
    });

  const placed = place(isCountrysideAddress(basket.address ?? "") ? "prepay" : "cod").pipe(
    Effect.catchTags({
      InvalidOrder: (error) =>
        error.reason === "cod_not_allowed" ? place("prepay") : Effect.fail(error),
    }),
    Effect.flatMap(({ orderId }) => sayOrder(orderId, cause)),
    Effect.catchTags({
      ChatNotFound: Effect.die,
      MomNotInChat: Effect.die,
      ChatSaleRecorded: Effect.die,
      ChatBasketIncomplete: () => sayMissing(basket, step(cause, "need")),
      ChatOrderChanged: ({ short }) =>
        keepAvailable(basket, short).pipe(Effect.andThen(changedSummary(cause))),
      InvalidOrder: ({ reason }) => askMom({ reason: "order_create_failed", note: reason }, cause),
    }),
  );

  yield* isCurrent ? placed : changedSummary(cause);
});
