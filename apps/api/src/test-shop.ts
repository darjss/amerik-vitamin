import { BrandId, CategoryId, CustomerId, newId, OrderId, ProductId } from "@amerik/contracts";
import { Database, schema } from "@amerik/db";
import { testDatabase } from "@amerik/db/testing";
import { eq } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Option from "effect/Option";
import * as TestClock from "effect/testing/TestClock";
import { afterAll, beforeAll } from "vite-plus/test";

const { brands, categories, customers, orderLines, orders, products } = schema;

export const utcDate = (iso: string) => DateTime.toDateUtc(DateTime.makeUnsafe(iso));

const CREATED_AT = utcDate("2025-12-21T06:00:00.000Z");

export const CUSTOMER_ID = CustomerId.make("01940000-3000-7123-8000-000000000001");

const BRAND_ID = BrandId.make("01940000-3000-7123-8000-000000000002");

const CATEGORY_ID = CategoryId.make("01940000-3000-7123-8000-000000000003");

type Line = {
  readonly productId: ProductId;
  readonly quantity: number;
  readonly unitPrice: number;
};

export const withPorts = <A, E, R, Ports>(
  effect: Effect.Effect<A, E, R>,
  ports: Layer.Layer<Ports>,
) =>
  Layer.build(ports).pipe(
    Effect.flatMap((context) => Effect.provideContext(effect, context)),
    Effect.scoped,
  );

export const openTestShop = (defaultTime?: string) => {
  const runtime = ManagedRuntime.make(testDatabase);

  const runExit = <A, E>(effect: Effect.Effect<A, E, Database>, time = defaultTime) =>
    time === undefined
      ? runtime.runPromiseExit(effect)
      : runtime.runPromiseExit(
          withPorts(
            Effect.gen(function* runAt() {
              yield* TestClock.setTime(DateTime.toEpochMillis(DateTime.makeUnsafe(time)));

              return yield* effect;
            }),
            TestClock.layer(),
          ),
        );

  const run = async <A, E>(effect: Effect.Effect<A, E, Database>, time?: string) =>
    Effect.runPromise(await runExit(effect, time));

  const failureOf = async <A, E>(effect: Effect.Effect<A, E, Database>, time?: string) =>
    Exit.findErrorOption(await runExit(effect, time)).pipe(Option.getOrUndefined);

  const query = <A, E>(ask: (db: typeof Database.Service) => Effect.Effect<A, E>) =>
    run(Effect.flatMap(Database, ask));

  beforeAll(async () => {
    await query((db) =>
      db.insert(customers).values({
        id: CUSTOMER_ID,
        phone: "99445566",
        name: "Саран",
        address: "БГД 3-р хороолол",
        createdAt: CREATED_AT,
      }),
    );
    await query((db) =>
      db
        .insert(brands)
        .values({ id: BRAND_ID, name: "Test Brand", slug: "test-brand", createdAt: CREATED_AT }),
    );
    await query((db) =>
      db.insert(categories).values({
        id: CATEGORY_ID,
        name: "Test Category",
        slug: "test-category",
        position: 1,
        createdAt: CREATED_AT,
      }),
    );
  });

  afterAll(() => runtime.dispose());

  const createProduct = async (
    slug: string,
    values: { price: number; stock: number } & Partial<typeof products.$inferInsert>,
  ) => {
    const id = await run(newId(ProductId));
    await query((db) =>
      db.insert(products).values({
        id,
        brandId: BRAND_ID,
        categoryId: CATEGORY_ID,
        line: slug,
        count: 90,
        form: "softgel",
        name: `Product ${slug}`,
        nameMn: `Бүтээгдэхүүн ${slug}`,
        slug,
        cost: 30_000,
        createdAt: CREATED_AT,
        ...values,
      }),
    );

    return id;
  };

  const insertOrder = async (
    values: Partial<typeof orders.$inferInsert>,
    ...lines: ReadonlyArray<Line>
  ) => {
    const orderId = await run(newId(OrderId));
    const [{ deliveryFee }] = await query((db) => db.select().from(schema.storeConfig));

    const total = lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, deliveryFee);

    const [{ number }] = await query((db) =>
      db
        .insert(orders)
        .values({
          id: orderId,
          customerId: CUSTOMER_ID,
          status: "new",
          terms: "prepay",
          source: "web",
          fulfillment: "courier",
          address: "СБД 1-р хороолол 5-р байр",
          deliveryFee,
          total,
          createdAt: CREATED_AT,
          ...values,
        })
        .returning({ number: orders.number }),
    );

    for (const line of lines) {
      await query((db) => db.insert(orderLines).values({ orderId, ...line }));
    }

    return { orderId, orderNumber: number, total };
  };

  const stockOf = async (productId: ProductId) => {
    const [product] = await query((db) =>
      db.select().from(products).where(eq(products.id, productId)),
    );

    return product.stock;
  };

  const orderOf = async (orderId: OrderId) => {
    const [order] = await query((db) => db.select().from(orders).where(eq(orders.id, orderId)));

    return order;
  };

  const clearOrders = async () => {
    for (const table of [
      schema.khanBankCredits,
      schema.deviceHeartbeats,
      schema.restockWaitlists,
      schema.stockMoves,
      schema.paymentLinks,
      schema.qpayInvoices,
      schema.outbox,
      schema.payments,
      schema.orderEvents,
      orderLines,
      orders,
      schema.chatMessages,
      schema.chats,
    ]) {
      await query((db) => db.delete(table));
    }
  };

  return {
    run,
    runExit,
    failureOf,
    query,
    createProduct,
    insertOrder,
    stockOf,
    orderOf,
    clearOrders,
  };
};
