import {
  ChatBasketIncomplete,
  ChatOrderChanged,
  InvalidOrder,
  MessengerIdentityId,
  MomNotInChat,
  newId,
  OrderNotFound,
  withoutAddressNote,
} from "@amerik/contracts";
import type {
  ChangeChatOrderAddress,
  ChatAction,
  ChatOrderAction,
  OrderSource,
  PaymentTerms,
  PlaceChatOrder,
} from "@amerik/contracts";
import { customerByPhone, Database, notify, schema, transaction } from "@amerik/db";
import { and, eq, inArray, isNull } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import type * as Redacted from "effect/Redacted";

import { sha256Hex } from "../http/crypto";
import { createPaymentLinkInTx } from "../http/payment-links";
import { tugrik } from "../providers/outbox";
import { classifyDeliveryZone } from "../providers/tu-delivery";
import { chatDriver, lockChat } from "./chats";
import { orderSummaries } from "./inbox";
import {
  cancelOrder,
  checkLines,
  ensureMutable,
  insertOrder,
  lockOrder,
  logEvent,
  paidSum,
  totalOf,
} from "./orders";
import { loadStoreConfig } from "./store";

const { chats, messengerIdentities, orders, products } = schema;

type LockedChat = Effect.Success<ReturnType<typeof lockChat>>;

const completeBasket = (chat: LockedChat, fulfillment: PlaceChatOrder["fulfillment"]) => {
  const address = fulfillment === "pickup" ? undefined : chat.address?.trim();
  const phone = chat.phone ?? "";

  const missing = [
    ...(chat.basket.length === 0 ? (["lines"] as const) : []),
    ...(phone === "" ? (["phone"] as const) : []),
    ...(fulfillment === "courier" && !address ? (["address"] as const) : []),
  ];

  return missing.length === 0
    ? Effect.succeed({ lines: chat.basket, phone, address })
    : Effect.fail(new ChatBasketIncomplete({ missing }));
};

const requireMomInChat = Effect.fn("chatOrders.requireMomInChat")(function* requireMomInChat({
  id: chatId,
}: LockedChat) {
  yield* Match.valueTags(yield* chatDriver(chatId), {
    Bot: () => Effect.fail(new MomNotInChat({ chatId })),
    Mom: () => Effect.void,
  });
});

const requireCountrysidePrepay = (
  { source, terms }: { readonly source: OrderSource; readonly terms: PaymentTerms },
  address: string | undefined,
) =>
  Effect.fail(new InvalidOrder({ reason: "cod_not_allowed" })).pipe(
    Effect.when(
      Effect.succeed(
        source === "messenger_bot" &&
          terms === "cod" &&
          classifyDeliveryZone(withoutAddressNote(address ?? "")) === "aimag",
      ),
    ),
  );

const priceBasket = Effect.fn("chatOrders.priceBasket")(function* priceBasket(
  lines: LockedChat["basket"],
  closedBy: PlaceChatOrder["closedBy"],
) {
  const db = yield* Database;

  const found = yield* db
    .select({ id: products.id, price: products.price, stock: products.stock })
    .from(products)
    .where(
      and(
        inArray(
          products.id,
          lines.map((line) => line.productId),
        ),
        isNull(products.archivedAt),
        closedBy === "bot" ? eq(products.active, true) : undefined,
      ),
    );

  const productById = new Map(found.map((row) => [row.id, row]));

  return lines.map(({ productId, quantity }) => {
    const product = productById.get(productId);
    const stock = closedBy === "mom" ? null : product?.stock;

    const available =
      product === undefined ? 0 : Math.min(quantity, Math.max(0, stock ?? quantity));

    return { productId, quantity, available, unitPrice: product?.price ?? 0 };
  });
});

const saveOrder = Effect.fn("chatOrders.saveOrder")(function* saveOrder(
  chat: LockedChat,
  input: PlaceChatOrder,
  placementKey: string,
  actor: string,
) {
  const db = yield* Database;
  const { closedBy, agreedTotal, terms, fulfillment, name, notes } = input;
  const { lines, phone, address } = yield* completeBasket(chat, fulfillment);
  const source = closedBy === "mom" ? "messenger_human" : "messenger_bot";

  yield* checkLines(source, lines);
  yield* requireCountrysidePrepay({ source, terms }, address);
  yield* requireMomInChat(chat).pipe(Effect.when(Effect.succeed(closedBy === "mom")));

  const deliveryFee = fulfillment === "pickup" ? 0 : (yield* loadStoreConfig()).chatDeliveryFee;
  const priced = yield* priceBasket(lines, closedBy);
  const short = priced.filter((line) => line.available < line.quantity);
  const sellable = priced.map((line) => ({ ...line, quantity: line.available }));

  const total = sellable.some((line) => line.quantity > 0) ? totalOf(sellable, deliveryFee) : 0;

  yield* Effect.fail(
    new ChatOrderChanged({
      total,
      short: short.map(({ productId, available }) => ({ productId, available })),
    }),
  ).pipe(Effect.when(Effect.succeed(short.length > 0 || total !== agreedTotal)));

  const customerId = yield* customerByPhone({ phone, name, address });

  const placed = yield* insertOrder(
    { source, terms, fulfillment, address, notes, deliveryFee, placementKey, chatId: chat.id },
    { customerId },
    priced.map(({ productId, quantity, unitPrice }) => ({ productId, quantity, unitPrice })),
    actor,
  );

  yield* db
    .insert(messengerIdentities)
    .values({
      id: yield* newId(MessengerIdentityId),
      customerId,
      pageId: chat.pageId,
      psid: chat.psid,
      createdAt: DateTime.toDateUtc(yield* DateTime.now),
    })
    .onConflictDoNothing({ target: [messengerIdentities.pageId, messengerIdentities.psid] });

  yield* db.update(chats).set({ basket: [], quotedTotal: null }).where(eq(chats.id, chat.id));

  return placed;
});

export const placeChatOrder = Effect.fn("placeChatOrder")(function* placeChatOrder(
  input: PlaceChatOrder,
  actor: string,
) {
  const db = yield* Database;
  const chat = yield* lockChat(input.chatId);
  const placementKey = yield* sha256Hex(JSON.stringify(["chat", chat.id, input.operationId]));

  const [placed] = yield* db
    .select({ orderId: orders.id, number: orders.number, total: orders.total })
    .from(orders)
    .where(eq(orders.placementKey, placementKey));

  return yield* Option.match(Option.fromNullishOr(placed), {
    onSome: Effect.succeed,
    onNone: () => saveOrder(chat, input, placementKey, actor),
  });
}, transaction);

const lockChatOrder = ({ chatId, orderId }: ChatOrderAction) =>
  lockOrder(orderId).pipe(
    Effect.filterOrFail(
      (order) => order.chatId === chatId,
      () => new OrderNotFound({ orderId }),
    ),
  );

export const listChatOrders = ({ chatId }: ChatAction) =>
  orderSummaries(eq(orders.chatId, chatId), { limit: 50, offset: 0 });

export const createChatPaymentLink = Effect.fn("createChatPaymentLink")(
  function* createChatPaymentLink(input: ChatOrderAction, secret: Redacted.Redacted<string>) {
    const order = yield* lockChatOrder(input);

    return yield* createPaymentLinkInTx(order.id, secret);
  },
  transaction,
);

export const changeChatOrderAddress = Effect.fn("changeChatOrderAddress")(
  function* changeChatOrderAddress(input: ChangeChatOrderAddress, actor: string) {
    const db = yield* Database;
    const order = yield* lockChatOrder(input);

    yield* Effect.gen(function* change() {
      yield* ensureMutable(order);
      yield* requireCountrysidePrepay(order, input.address);
      yield* db.update(orders).set({ address: input.address }).where(eq(orders.id, order.id));
      yield* logEvent(order.id, "edited", actor);
    }).pipe(Effect.when(Effect.succeed(order.address !== input.address)));
  },
  transaction,
);

export const cancelChatOrder = Effect.fn("cancelChatOrder")(function* cancelChatOrder(
  input: ChatOrderAction,
  actor: string,
) {
  const order = yield* lockChatOrder(input);

  yield* Effect.gen(function* cancel() {
    const paid = yield* paidSum(order.id);
    const refund = paid > 0 ? `, буцаах ${tugrik(paid)}` : "";

    yield* cancelOrder(order.id, actor);
    yield* notify("bot_handoff", `Чатаас цуцаллаа #${order.number}${refund}`);
  }).pipe(Effect.when(Effect.succeed(order.status !== "cancelled")));
}, transaction);
