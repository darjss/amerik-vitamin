import {
  ChatOperationId,
  ChatOrderChanged,
  ChatSendTaken,
  type ChatSender,
  ChatStep,
  InvalidCourierCashAmount,
  InvalidOrder,
  MessengerEventId,
  MessengerPageId,
  MomHasChat,
  MomNotInChat,
  type OrderId,
  OrderNotFound,
  Phone,
  type ProductId,
  SettleChatSend,
} from "@amerik/contracts";
import { schema } from "@amerik/db";
import { and, eq } from "drizzle-orm";
import * as Redacted from "effect/Redacted";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import { resolvePaymentLink } from "../http/payment-links.ts";
import { openTestShop, utcDate } from "../test-shop.ts";
import {
  cancelChatOrder,
  changeChatOrderAddress,
  createChatPaymentLink,
  listChatOrders,
  placeChatOrder,
} from "./chat-orders.ts";
import {
  listChatMessages,
  listUnansweredMessages,
  recordChatMessage,
  reserveChatSend,
  saveChatBasket,
  settleChatSend,
} from "./chats.ts";
import { collectCourierCash, handoffToCourier } from "./courier.ts";

const { deliveryDispatches, orderEvents, orders, outbox, payments, products, storeConfig } = schema;

const NOW = "2026-12-21T06:00:00.000Z";

describe("local /courier COD handoff and cash collection", () => {
  const shop = openTestShop();

  const createCodOrder = (productId: ProductId, quantity: number, unitPrice: number) =>
    shop.insertOrder(
      { terms: "cod", source: "messenger_human" },
      { productId, quantity, unitPrice },
    );

  const courierDispatches = (orderId: OrderId) =>
    shop.query((db) =>
      db
        .select()
        .from(deliveryDispatches)
        .where(
          and(
            eq(deliveryDispatches.orderId, orderId),
            eq(deliveryDispatches.provider, "local_courier"),
          ),
        ),
    );

  const outboxFor = (idempotencyKey: string) =>
    shop.query((db) => db.select().from(outbox).where(eq(outbox.idempotencyKey, idempotencyKey)));

  it("hands off Messenger COD order with getMoney === owed, deducts stock once, and replays idempotently", async () => {
    const productId = await shop.createProduct("courier-cod-1", { price: 50_000, stock: 10 });
    const order = await createCodOrder(productId, 2, 50_000);

    const first = await shop.run(handoffToCourier([order.orderId], "mom"));

    expect(first).toHaveLength(1);
    expect(first[0]?.getMoney).toBe(order.total);
    expect(first[0]?.idempotent).toBe(false);
    expect(await shop.stockOf(productId)).toBe(8);

    const shipped = await shop.orderOf(order.orderId);

    expect(shipped.status).toBe("shipped");
    expect(shipped.stockDeductedAt).not.toBeNull();

    const replay = await shop.run(handoffToCourier([order.orderId], "mom"));

    expect(replay).toHaveLength(1);
    expect(replay[0]?.idempotent).toBe(true);
    expect(replay[0]?.dispatchId).toBe(first[0]?.dispatchId);
    expect(await shop.stockOf(productId)).toBe(8);

    const dispatches = await courierDispatches(order.orderId);

    expect(dispatches).toHaveLength(1);
    expect(dispatches[0]?.getMoney).toBe(order.total);

    const texts = await shop.query((db) =>
      db.select().from(outbox).where(eq(outbox.kind, "order_dispatched")),
    );

    expect(texts).toHaveLength(0);
  });

  it("collectCourierCash records cash payment, delivers order, and writes order_paid + capi_purchase outbox rows", async () => {
    const productId = await shop.createProduct("courier-cash-1", { price: 60_000, stock: 5 });
    const { orderId, orderNumber, total } = await createCodOrder(productId, 1, 60_000);

    await shop.run(handoffToCourier([orderId], "mom"));

    expect(
      await shop.failureOf(collectCourierCash({ orderId, amount: 0 }, "courier-1")),
    ).toBeInstanceOf(InvalidCourierCashAmount);

    const collect = collectCourierCash(
      { orderId, amount: total, providerRef: `cash-ref-${orderId}` },
      "courier-1",
    );

    const collected = await shop.run(collect);

    expect(collected.status).toBe("delivered");
    expect(collected.paid).toBe(total);
    expect(collected.balance).toBe(0);
    expect(collected.idempotent).toBe(false);

    const replay = await shop.run(collect);

    expect(replay.idempotent).toBe(true);
    expect(replay.paymentId).toBe(collected.paymentId);

    const paymentRows = await shop.query((db) =>
      db.select().from(payments).where(eq(payments.orderId, orderId)),
    );

    expect(paymentRows).toHaveLength(1);
    expect(paymentRows[0]?.method).toBe("cash");

    const [dispatchRow] = await courierDispatches(orderId);

    expect(dispatchRow.status).toBe("delivered");
    expect(dispatchRow.deliveredAt).not.toBeNull();

    const paidOutbox = await outboxFor(`order_paid:${orderId}`);

    expect(paidOutbox).toHaveLength(1);
    expect(paidOutbox[0]?.kind).toBe("order_paid");

    const capiOutbox = await outboxFor(`capi_purchase:${orderId}`);

    expect(capiOutbox).toHaveLength(1);
    expect(capiOutbox[0]?.kind).toBe("capi_purchase");
    expect(capiOutbox[0]?.payload).toEqual({ orderId, orderNumber, value: total, currency: "MNT" });

    const deliveredEvents = await shop.query((db) =>
      db
        .select()
        .from(orderEvents)
        .where(and(eq(orderEvents.orderId, orderId), eq(orderEvents.type, "delivered"))),
    );

    expect(deliveredEvents).toHaveLength(1);
  });
});

describe("Messenger chats and their orders", () => {
  const shop = openTestShop(NOW);
  const secret = Redacted.make("test-only-key");

  beforeEach(() => shop.clearOrders());

  const say = (sender: typeof ChatSender.Type, event: string, writtenAt: string, psid = "psid-1") =>
    recordChatMessage({
      pageId: MessengerPageId.make("page-1"),
      psid,
      eventId: MessengerEventId.make(event),
      sender,
      text: event,
      attachments: [],
      writtenAt: utcDate(writtenAt),
    });

  it("records a message once, sends once, and never sends over mom", async () => {
    const [first, twin] = await Promise.all([
      shop.run(say("customer", "m1", "2026-12-21T05:58:00.000Z")),
      shop.run(say("customer", "m1", "2026-12-21T05:58:00.000Z")),
    ]);

    expect([first.isNew, twin.isNew].filter(Boolean)).toHaveLength(1);
    expect(twin.messageId).toBe(first.messageId);
    const { chatId } = first;

    const send = (operation: string) => ({
      chatId,
      operationId: ChatOperationId.make(operation),
      text: "Сайн байна уу",
      attachments: [],
      answersId: first.messageId,
    });

    const unanswered = () =>
      shop.run(
        listUnansweredMessages({
          writtenAfter: utcDate("2026-12-21T00:00:00.000Z"),
          writtenBefore: utcDate(NOW),
          limit: 10,
        }),
      );

    await shop.run(reserveChatSend(send("reply:1")));
    expect(await shop.failureOf(reserveChatSend(send("reply:1")))).toEqual(
      new ChatSendTaken({ operationId: ChatOperationId.make("reply:1"), status: "reserved" }),
    );
    expect(await unanswered()).toMatchObject([
      { messageId: first.messageId, hasUnsettledSend: true },
    ]);

    await shop.run(say("bot", "echo-1", "2026-12-21T05:59:00.000Z"));
    await shop.run(
      settleChatSend({
        ...send("reply:1"),
        outcome: SettleChatSend.fields.outcome.cases.Sent.make({
          eventId: MessengerEventId.make("echo-1"),
        }),
      }),
    );
    expect(await unanswered()).toEqual([]);

    const taken = await shop.run(say("mom", "mom-1", "2026-12-21T05:59:30.000Z"));
    const until = utcDate("2026-12-21T06:04:30.000Z");
    expect(taken.next).toEqual(ChatStep.cases.WakeAt.make({ at: until }));
    expect(await shop.failureOf(reserveChatSend(send("reply:2")))).toEqual(
      new MomHasChat({ chatId, until }),
    );
    await shop.run(reserveChatSend(send("reply:2")), "2026-12-21T06:04:30.000Z");

    expect(
      (await shop.run(listChatMessages({ chatId, limit: 10 }))).map((row) => [
        row.sender,
        row.sendStatus,
      ]),
    ).toEqual([
      ["customer", null],
      ["mom", null],
      ["bot", "sent"],
      ["bot", "reserved"],
    ]);
  });

  it("places one chat order at the agreed total and keeps it inside its chat", async () => {
    const productId = await shop.createProduct("chat-d3", { price: 45_000, stock: 10 });
    const [config] = await shop.query((db) => db.select().from(storeConfig));
    const { chatId } = await shop.run(say("customer", "m1", NOW));
    const other = await shop.run(say("customer", "m2", NOW, "psid-2"));

    await shop.run(
      saveChatBasket({
        chatId,
        lines: [{ productId, quantity: 1 }],
        phone: Phone.make("99112236"),
        address: "СБД 1-р хороо",
        quotedTotal: 45_000,
      }),
    );

    const payFirst = new InvalidOrder({ reason: "cod_not_allowed" });

    const total = 45_000 + config.chatDeliveryFee;

    const order = {
      chatId,
      operationId: ChatOperationId.make("order:1"),
      closedBy: "bot" as const,
      agreedTotal: 45_000,
      terms: "cod" as const,
      fulfillment: "courier" as const,
    };

    const setStock = (stock: number) =>
      shop.query((db) => db.update(products).set({ stock }).where(eq(products.id, productId)));

    expect(await shop.failureOf(placeChatOrder(order, "bot"))).toEqual(
      new ChatOrderChanged({ total, short: [] }),
    );
    await setStock(0);
    const soldOut = await shop.failureOf(placeChatOrder({ ...order, agreedTotal: total }, "bot"));
    await setStock(10);
    expect(soldOut).toEqual(
      new ChatOrderChanged({ total: 0, short: [{ productId, available: 0 }] }),
    );

    const [placed, twin] = await Promise.all([
      shop.run(placeChatOrder({ ...order, agreedTotal: total }, "bot")),
      shop.run(placeChatOrder({ ...order, agreedTotal: total }, "bot")),
    ]);

    expect(twin).toEqual(placed);
    expect(placed.total).toBe(total);
    expect(await shop.query((db) => db.select().from(orders))).toHaveLength(1);

    const { orderId } = placed;
    const stranger = { chatId: other.chatId, orderId };
    const refused = new OrderNotFound({ orderId });
    expect(await shop.failureOf(createChatPaymentLink(stranger, secret))).toEqual(refused);
    expect(await shop.failureOf(cancelChatOrder(stranger, "bot"))).toEqual(refused);
    expect(
      await shop.failureOf(changeChatOrderAddress({ ...stranger, address: "ХУД" }, "bot")),
    ).toEqual(refused);
    expect(await shop.run(listChatOrders({ chatId: other.chatId }))).toEqual([]);

    const link = await shop.run(createChatPaymentLink({ chatId, orderId }, secret));
    expect((await shop.run(resolvePaymentLink(link.code, secret))).order.id).toBe(orderId);
    expect(
      await shop.failureOf(
        changeChatOrderAddress({ chatId, orderId, address: "Дархан-Уул аймаг" }, "bot"),
      ),
    ).toEqual(payFirst);
    await shop.run(changeChatOrderAddress({ chatId, orderId, address: "ХУД" }, "bot"));
    await shop.run(cancelChatOrder({ chatId, orderId }, "bot"));
    await shop.run(cancelChatOrder({ chatId, orderId }, "bot"));
    expect(await shop.run(listChatOrders({ chatId }))).toMatchObject([
      { id: orderId, address: "ХУД", status: "cancelled" },
    ]);
  });

  it("saves a sale mom closed at zero stock, but only in a chat she wrote in", async () => {
    const productId = await shop.createProduct("chat-omega", { price: 60_000, stock: 0 });
    const { chatId } = await shop.run(say("customer", "m1", NOW));

    await shop.run(
      saveChatBasket({
        chatId,
        lines: [{ productId, quantity: 1 }],
        phone: Phone.make("99112237"),
        address: null,
        quotedTotal: null,
      }),
    );

    const place = placeChatOrder(
      {
        chatId,
        operationId: ChatOperationId.make("order:1"),
        closedBy: "mom",
        agreedTotal: 60_000,
        terms: "cod",
        fulfillment: "pickup",
      },
      "bot",
    );

    expect(await shop.failureOf(place)).toEqual(new MomNotInChat({ chatId }));
    await shop.run(say("mom", "mom-1", NOW));
    const { orderId } = await shop.run(place);
    expect(await shop.orderOf(orderId)).toMatchObject({
      source: "messenger_human",
      deliveryFee: 0,
      chatId,
    });
  });
});
