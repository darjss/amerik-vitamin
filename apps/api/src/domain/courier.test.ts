import { BrandId, CategoryId, CustomerId, newId, OrderId, ProductId } from "@amerik/contracts";
import { Database, schema } from "@amerik/db";
import { testDatabase } from "@amerik/db/testing";
import { and, eq } from "drizzle-orm";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Scope from "effect/Scope";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { collectCourierCash, handoffToCourier } from "./courier.ts";

const {
  brands,
  categories,
  customers,
  orderEvents,
  orderLines,
  orders,
  outbox,
  payments,
  products,
  storeConfig,
} = schema;

const { deliveryDispatches } = schema;

const FIXED_DATE = DateTime.toDateUtc(DateTime.makeUnsafe(1_766_300_000_000));

describe("local /courier COD handoff and cash collection", () => {
  let scope: Scope.Closeable;
  let db: typeof Database.Service;
  let dbLayer: Layer.Layer<Database>;
  let feeFromConfig: number;
  let customerId: CustomerId;
  let brandId: BrandId;
  let categoryId: CategoryId;

  const createProduct = async (slug: string, stock: number, price: number) => {
    const productId = await Effect.runPromise(newId(ProductId));

    await Effect.runPromise(
      db.insert(products).values({
        id: productId,
        brandId,
        categoryId,
        line: slug,
        count: 90,
        form: "capsule",
        name: `Product ${slug}`,
        nameMn: `Бүтээгдэхүүн ${slug}`,
        slug,
        price,
        stock,
        cost: 30_000,
        createdAt: FIXED_DATE,
      }),
    );

    return productId;
  };

  const createCodOrder = async (productId: ProductId, quantity: number, unitPrice: number) => {
    const orderId = await Effect.runPromise(newId(OrderId));
    const total = quantity * unitPrice + feeFromConfig;

    const [inserted] = await Effect.runPromise(
      db
        .insert(orders)
        .values({
          id: orderId,
          customerId,
          status: "new",
          terms: "cod",
          source: "messenger_human",
          fulfillment: "courier",
          address: "ХУД 11-р хороо Зайсан",
          deliveryFee: feeFromConfig,
          total,
          createdAt: FIXED_DATE,
        })
        .returning({ number: orders.number }),
    );

    await Effect.runPromise(
      db.insert(orderLines).values({
        orderId,
        productId,
        quantity,
        unitPrice,
      }),
    );

    return { orderId, orderNumber: inserted.number, total };
  };

  beforeAll(async () => {
    scope = await Effect.runPromise(Scope.make());

    const context = await Effect.runPromise(Layer.buildWithScope(testDatabase, scope));

    db = Context.get(context, Database);
    dbLayer = Layer.succeed(Database, db);

    const [configRow] = await Effect.runPromise(
      db
        .select({ deliveryFee: storeConfig.deliveryFee })
        .from(storeConfig)
        .where(eq(storeConfig.id, 1)),
    );

    feeFromConfig = configRow.deliveryFee;

    customerId = await Effect.runPromise(newId(CustomerId));
    brandId = await Effect.runPromise(newId(BrandId));
    categoryId = await Effect.runPromise(newId(CategoryId));

    await Effect.runPromise(
      db.insert(customers).values({
        id: customerId,
        phone: "88001122",
        name: "Болд",
        address: "ХУД 11-р хороо",
        createdAt: FIXED_DATE,
      }),
    );

    await Effect.runPromise(
      db.insert(brands).values({
        id: brandId,
        name: "Courier Test Brand",
        slug: "courier-test-brand",
        createdAt: FIXED_DATE,
      }),
    );

    await Effect.runPromise(
      db.insert(categories).values({
        id: categoryId,
        name: "Courier Test Category",
        slug: "courier-test-category",
        position: 1,
        createdAt: FIXED_DATE,
      }),
    );
  });

  afterAll(async () => {
    await Effect.runPromise(Scope.close(scope, Exit.void));
  });

  it("hands off Messenger COD order with getMoney === owed, deducts stock once, and replays idempotently", async () => {
    const productId = await createProduct("courier-cod-1", 10, 50_000);
    const order = await createCodOrder(productId, 2, 50_000);

    const first = await Effect.runPromise(
      handoffToCourier([order.orderId], "mom").pipe(Effect.provide(dbLayer)),
    );

    expect(first).toHaveLength(1);
    expect(first[0]?.getMoney).toBe(order.total);
    expect(first[0]?.idempotent).toBe(false);

    const [afterFirstProduct] = await Effect.runPromise(
      db.select({ stock: products.stock }).from(products).where(eq(products.id, productId)),
    );

    expect(afterFirstProduct?.stock).toBe(8);

    const [afterFirstOrder] = await Effect.runPromise(
      db.select().from(orders).where(eq(orders.id, order.orderId)),
    );

    expect(afterFirstOrder?.status).toBe("shipped");
    expect(afterFirstOrder?.stockDeductedAt).not.toBeNull();

    const replay = await Effect.runPromise(
      handoffToCourier([order.orderId], "mom").pipe(Effect.provide(dbLayer)),
    );

    expect(replay).toHaveLength(1);
    expect(replay[0]?.idempotent).toBe(true);
    expect(replay[0]?.dispatchId).toBe(first[0]?.dispatchId);

    const [afterReplayProduct] = await Effect.runPromise(
      db.select({ stock: products.stock }).from(products).where(eq(products.id, productId)),
    );

    expect(afterReplayProduct?.stock).toBe(8);

    const dispatches = await Effect.runPromise(
      db
        .select()
        .from(deliveryDispatches)
        .where(
          and(
            eq(deliveryDispatches.orderId, order.orderId),
            eq(deliveryDispatches.provider, "local_courier"),
          ),
        ),
    );

    expect(dispatches).toHaveLength(1);
    expect(dispatches[0]?.getMoney).toBe(order.total);

    const [sms] = await Effect.runPromise(
      db.select().from(outbox).where(eq(outbox.kind, "order_dispatched")),
    );

    expect(sms?.text).toBe(
      `Amerik Vitamin: Zahialga #${order.orderNumber} hurgeltend garlaa. Kuriert tuluh dun: ${order.total.toLocaleString("en-US")}₮.`,
    );
  });

  it("collectCourierCash records cash payment, delivers order, and writes order_paid + capi_purchase outbox rows", async () => {
    const productId = await createProduct("courier-cash-1", 5, 60_000);
    const order = await createCodOrder(productId, 1, 60_000);

    await Effect.runPromise(handoffToCourier([order.orderId], "mom").pipe(Effect.provide(dbLayer)));

    const badAmountExit = await Effect.runPromiseExit(
      collectCourierCash({ orderId: order.orderId, amount: 0 }, "courier-1").pipe(
        Effect.provide(dbLayer),
      ),
    );

    expect(Exit.isFailure(badAmountExit)).toBe(true);
    expect(Exit.isFailure(badAmountExit) ? String(badAmountExit.cause) : "").toContain(
      "InvalidCourierCashAmount",
    );

    const collected = await Effect.runPromise(
      collectCourierCash(
        { orderId: order.orderId, amount: order.total, providerRef: `cash-ref-${order.orderId}` },
        "courier-1",
      ).pipe(Effect.provide(dbLayer)),
    );

    expect(collected.status).toBe("delivered");
    expect(collected.paid).toBe(order.total);
    expect(collected.balance).toBe(0);
    expect(collected.idempotent).toBe(false);

    const replay = await Effect.runPromise(
      collectCourierCash(
        { orderId: order.orderId, amount: order.total, providerRef: `cash-ref-${order.orderId}` },
        "courier-1",
      ).pipe(Effect.provide(dbLayer)),
    );

    expect(replay.idempotent).toBe(true);
    expect(replay.paymentId).toBe(collected.paymentId);

    const paymentRows = await Effect.runPromise(
      db.select().from(payments).where(eq(payments.orderId, order.orderId)),
    );

    expect(paymentRows).toHaveLength(1);
    expect(paymentRows[0]?.method).toBe("cash");

    const [dispatchRow] = await Effect.runPromise(
      db
        .select()
        .from(deliveryDispatches)
        .where(
          and(
            eq(deliveryDispatches.orderId, order.orderId),
            eq(deliveryDispatches.provider, "local_courier"),
          ),
        ),
    );

    expect(dispatchRow?.status).toBe("delivered");
    expect(dispatchRow?.deliveredAt).not.toBeNull();

    const paidOutbox = await Effect.runPromise(
      db
        .select()
        .from(outbox)
        .where(eq(outbox.idempotencyKey, `order_paid:${order.orderId}`)),
    );

    expect(paidOutbox).toHaveLength(1);
    expect(paidOutbox[0]?.kind).toBe("order_paid");

    const capiOutbox = await Effect.runPromise(
      db
        .select()
        .from(outbox)
        .where(eq(outbox.idempotencyKey, `capi_purchase:${order.orderId}`)),
    );

    expect(capiOutbox).toHaveLength(1);
    expect(capiOutbox[0]?.kind).toBe("capi_purchase");
    expect(capiOutbox[0]?.payload).toEqual({
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      value: order.total,
      currency: "MNT",
    });

    const deliveredEvents = await Effect.runPromise(
      db
        .select()
        .from(orderEvents)
        .where(and(eq(orderEvents.orderId, order.orderId), eq(orderEvents.type, "delivered"))),
    );

    expect(deliveredEvents).toHaveLength(1);
  });
});
