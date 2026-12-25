import {
  ChatBasketIncomplete,
  ChatOrderChanged,
  ChatSaleRecorded,
  InvalidOrder,
  MessengerIdentityId,
  MomNotInChat,
  newId,
  OrderNotFound,
  withoutAddressNote,
} from "@amerik/contracts";
import type {
  AgreedSale,
  ChangeChatOrderAddress,
  ChatAction,
  ChatOrderAction,
  OrderSource,
  PaymentTerms,
  PlaceChatOrder,
  ProductId,
} from "@amerik/contracts";
import { customerByPhone, Database, notify, schema, transaction } from "@amerik/db";
import { and, desc, eq, exists, gte, inArray, isNull, ne, or } from "drizzle-orm";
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

const { chats, customers, messengerIdentities, orderLines, orders, products } = schema;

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
    .select({
      id: products.id,
      name: products.name,
      price: products.price,
      stock: products.stock,
    })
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

    return {
      productId,
      quantity,
      available,
      name: product?.name ?? "",
      unitPrice: product?.price ?? 0,
    };
  });
});

const SAME_SALE = { days: 3 };

const refuseRecordedSale = Effect.fn("chatOrders.refuseRecordedSale")(function* refuseRecordedSale(
  { agreedAt, phone, lines }: AgreedSale,
  agreedTotal: number,
) {
  const db = yield* Database;

  const [recorded] = yield* db
    .select({ number: orders.number, placedAt: orders.createdAt })
    .from(orders)
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .where(
      and(
        eq(customers.phone, phone),
        gte(
          orders.createdAt,
          DateTime.toDateUtc(DateTime.subtract(DateTime.fromDateUnsafe(agreedAt), SAME_SALE)),
        ),
        or(ne(orders.status, "cancelled"), gte(orders.createdAt, agreedAt)),
        or(
          eq(orders.total, agreedTotal),
          exists(
            db
              .select({ productId: orderLines.productId })
              .from(orderLines)
              .where(
                and(
                  eq(orderLines.orderId, orders.id),
                  inArray(
                    orderLines.productId,
                    lines.map(({ productId }) => productId),
                  ),
                ),
              ),
          ),
        ),
      ),
    )
    .orderBy(desc(orders.createdAt))
    .limit(1);

  yield* Option.match(Option.fromNullishOr(recorded), {
    onNone: () => Effect.void,
    onSome: (order) => Effect.fail(new ChatSaleRecorded(order)),
  });
});

type PricedSale = {
  readonly lines: ReadonlyArray<
    Effect.Success<ReturnType<typeof priceBasket>>[number] & { readonly shopPrice: number }
  >;
  readonly deliveryFee: number;
  readonly shopFee: number;
};

const snapshot = (
  lines: ReadonlyArray<{
    readonly productId: ProductId;
    readonly quantity: number;
    readonly unitPrice: number;
  }>,
  deliveryFee: number,
) => ({
  lines: lines.map(({ productId, quantity, unitPrice }) => ({ productId, quantity, unitPrice })),
  deliveryFee,
  total: totalOf(lines, deliveryFee),
});

const beside = (agreed: number, shop: number) =>
  agreed === shop ? tugrik(agreed) : `${tugrik(agreed)} (дэлгүүрт ${tugrik(shop)})`;

const recordSale = (
  { lines, deliveryFee, shopFee }: PricedSale,
  { phone, address }: { readonly phone: string; readonly address: string | undefined },
) => ({
  prices: {
    before: snapshot(
      lines.map((line) => ({ ...line, unitPrice: line.shopPrice })),
      shopFee,
    ),
    after: snapshot(lines, deliveryFee),
  },
  note: [
    "",
    "Таны чатаар тохирсныг бүртгэлээ:",
    ...lines.map(
      ({ name, quantity, unitPrice, shopPrice }) =>
        `${name} ×${quantity} — ${beside(unitPrice * quantity, shopPrice * quantity)}`,
    ),
    ...(address === undefined
      ? ["Өөрөө ирж авна", ...(deliveryFee === 0 ? [] : [`Нэмэлт: ${tugrik(deliveryFee)}`])]
      : [`Хүргэлт: ${beside(deliveryFee, shopFee)}`, `Хаяг: ${address}`]),
    `Утас: ${phone}`,
    "Буруу бол самбараас засаарай.",
  ].join("\n"),
});

const saveOrder = Effect.fn("chatOrders.saveOrder")(function* saveOrder(
  chat: LockedChat,
  input: PlaceChatOrder,
  placementKey: string,
  actor: string,
) {
  const db = yield* Database;
  const { closedBy, agreedTotal, terms, fulfillment, name, notes, sale } = input;

  const { lines, phone, address } = yield* completeBasket(
    sale === undefined
      ? chat
      : { ...chat, basket: sale.lines, phone: sale.phone, address: sale.address },
    fulfillment,
  );

  const source = closedBy === "mom" ? "messenger_human" : "messenger_bot";

  yield* checkLines(source, sale?.lines ?? lines);
  yield* requireCountrysidePrepay({ source, terms }, address);
  yield* requireMomInChat(chat).pipe(Effect.when(Effect.succeed(closedBy === "mom")));

  const shopFee = fulfillment === "pickup" ? 0 : (yield* loadStoreConfig()).chatDeliveryFee;
  const deliveryFee = sale?.deliveryFee ?? shopFee;
  const agreedPrices = new Map(sale?.lines.map((line) => [line.productId, line.unitPrice]));

  const priced = (yield* priceBasket(lines, closedBy)).map((line) => ({
    ...line,
    shopPrice: line.unitPrice,
    unitPrice: agreedPrices.get(line.productId) ?? line.unitPrice,
  }));

  const short = priced.filter((line) => line.available < line.quantity);
  const sellable = priced.map((line) => ({ ...line, quantity: line.available }));

  const total = sellable.some((line) => line.quantity > 0) ? totalOf(sellable, deliveryFee) : 0;

  yield* Effect.fail(
    new ChatOrderChanged({
      total,
      short: short.map(({ productId, available }) => ({ productId, available })),
    }),
  ).pipe(Effect.when(Effect.succeed(short.length > 0 || total !== agreedTotal)));

  yield* sale === undefined ? Effect.void : refuseRecordedSale(sale, agreedTotal);
  const customerId = yield* customerByPhone({ phone, name, address });

  const placed = yield* insertOrder(
    { source, terms, fulfillment, address, notes, deliveryFee, placementKey, chatId: chat.id },
    { customerId },
    priced.map(({ productId, quantity, unitPrice }) => ({ productId, quantity, unitPrice })),
    actor,
    sale === undefined
      ? undefined
      : recordSale({ lines: priced, deliveryFee, shopFee }, { phone, address }),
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

  const sold = new Set(lines.map(({ productId }) => productId));
  const basket = chat.basket.filter(({ productId }) => !sold.has(productId));

  yield* db
    .update(chats)
    .set(
      basket.length === 0
        ? { basket, quotedTotal: null, phone, address: address ?? chat.address }
        : { basket, quotedTotal: basket.length === chat.basket.length ? chat.quotedTotal : null },
    )
    .where(eq(chats.id, chat.id));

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
