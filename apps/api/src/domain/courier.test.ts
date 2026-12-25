import { InvalidCourierCashAmount, type OrderId, type ProductId } from "@amerik/contracts";
import { schema } from "@amerik/db";
import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vite-plus/test";

import { openTestShop } from "../test-shop.ts";
import { collectCourierCash, handoffToCourier } from "./courier.ts";

const { deliveryDispatches, orderEvents, outbox, payments } = schema;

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
