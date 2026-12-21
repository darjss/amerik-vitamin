import { BrandId, CategoryId, PaymentLinkId, ProductId, QPayInvoiceId } from "@amerik/contracts";
import { Database, schema, schemaV22 } from "@amerik/db";
import { testDatabase } from "@amerik/db/testing";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Scope from "effect/Scope";
import * as TestClock from "effect/testing/TestClock";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";

import { sha256Hex } from "./khan-sms.ts";
import { placeOrder } from "./orders.ts";
import { createPaymentLink, resolvePaymentLink } from "./payment-links.ts";

const { brands, categories, orderLines, orders, outbox, payments, products, qpayInvoices } = schema;

const { paymentLinks } = schemaV22;

const FIXED_ISO = "2026-12-21T06:00:00.000Z";

const AFTER_EXPIRY_ISO = "2026-12-30T06:00:00.000Z";

describe("payment-links", () => {
  let scope: Scope.Closeable;
  let db: typeof Database.Service;
  let productId: ProductId;

  const run = <A, E>(
    effect: Effect.Effect<A, E, Database>,
    isoTime: string = FIXED_ISO,
  ): Promise<A> =>
    Effect.runPromise(
      Effect.gen(function* runAt() {
        yield* TestClock.setTime(DateTime.toEpochMillis(DateTime.makeUnsafe(isoTime)));

        return yield* effect;
      }).pipe(Effect.provide(Layer.mergeAll(Layer.succeed(Database, db), TestClock.layer()))),
    );

  const runExit = <A, E>(
    effect: Effect.Effect<A, E, Database>,
    isoTime: string = FIXED_ISO,
  ): Promise<Exit.Exit<A, E>> =>
    Effect.runPromiseExit(
      Effect.gen(function* runAt() {
        yield* TestClock.setTime(DateTime.toEpochMillis(DateTime.makeUnsafe(isoTime)));

        return yield* effect;
      }).pipe(Effect.provide(Layer.mergeAll(Layer.succeed(Database, db), TestClock.layer()))),
    );

  beforeAll(async () => {
    scope = await Effect.runPromise(Scope.make());
    const context = await Effect.runPromise(Layer.buildWithScope(testDatabase, scope));
    db = Context.get(context, Database);

    const brandId = BrandId.make("01940000-2000-7000-8000-000000000001");
    const categoryId = CategoryId.make("01940000-2000-7000-8000-000000000002");
    productId = ProductId.make("01940000-2000-7000-8000-000000000003");
    const createdAt = DateTime.toDateUtc(DateTime.makeUnsafe(FIXED_ISO));

    await Effect.runPromise(
      db.insert(brands).values({
        id: brandId,
        name: "PayLink Brand",
        slug: "paylink-brand",
        createdAt,
      }),
    );

    await Effect.runPromise(
      db.insert(categories).values({
        id: categoryId,
        name: "PayLink Category",
        slug: "paylink-category",
        position: 1,
        createdAt,
      }),
    );

    await Effect.runPromise(
      db.insert(products).values({
        id: productId,
        brandId,
        categoryId,
        line: "D3",
        count: 120,
        form: "softgel",
        name: "Vitamin D3 120",
        nameMn: "Витамин D3 120",
        slug: "paylink-d3-120",
        price: 45000,
        stock: 10,
        createdAt,
      }),
    );
  });

  beforeEach(async () => {
    await Effect.runPromise(db.delete(paymentLinks));
    await Effect.runPromise(db.delete(qpayInvoices));
    await Effect.runPromise(db.delete(outbox));
    await Effect.runPromise(db.delete(payments));
    await Effect.runPromise(db.delete(schema.orderEvents));
    await Effect.runPromise(db.delete(orderLines));
    await Effect.runPromise(db.delete(orders));
  });

  afterAll(async () => {
    await Effect.runPromise(Scope.close(scope, Exit.void));
  });

  it("creates a link, reuses existing non-expired link, and resolves order + storeConfig", async () => {
    const placed = await run(
      placeOrder(
        {
          source: "web",
          terms: "prepay",
          fulfillment: "courier",
          deliveryFee: 7000,
          lines: [{ productId, quantity: 1 }],
        },
        "store",
      ),
    );

    await Effect.runPromise(
      db.insert(qpayInvoices).values({
        id: QPayInvoiceId.make("inv_test_1"),
        orderId: placed.orderId,
        amount: placed.total,
        createdAt: DateTime.toDateUtc(DateTime.makeUnsafe(FIXED_ISO)),
      }),
    );

    const first = await run(createPaymentLink(placed.orderId));
    const second = await run(createPaymentLink(placed.orderId));
    expect(second.code).toBe(first.code);

    const resolved = await run(resolvePaymentLink(first.code));
    expect(resolved.order.id).toBe(placed.orderId);
    expect(resolved.order.total).toBe(52000);
    expect(resolved.order.balance).toBe(52000);
    expect(resolved.order.lines).toHaveLength(1);
    expect(resolved.invoices).toHaveLength(1);
    expect(resolved.storeConfig.khanAccount).toBe("7435");
  });

  it("fails with PaymentLinkNotFound for unknown or expired codes", async () => {
    const unknownExit = await runExit(resolvePaymentLink("does-not-exist"));
    expect(Exit.isFailure(unknownExit)).toBe(true);

    const placed = await run(
      placeOrder(
        {
          source: "web",
          terms: "prepay",
          fulfillment: "courier",
          deliveryFee: 7000,
          lines: [{ productId, quantity: 1 }],
        },
        "store",
      ),
    );

    const expiredCode = "expired12345";
    const tokenHash = await Effect.runPromise(sha256Hex(expiredCode));

    await Effect.runPromise(
      db.insert(paymentLinks).values({
        id: PaymentLinkId.make("01940000-2000-7000-8000-000000000099"),
        orderId: placed.orderId,
        code: expiredCode,
        tokenHash,
        expiresAt: DateTime.toDateUtc(DateTime.makeUnsafe(FIXED_ISO)),
        createdAt: DateTime.toDateUtc(DateTime.makeUnsafe(FIXED_ISO)),
      }),
    );

    const expiredExit = await runExit(resolvePaymentLink(expiredCode), AFTER_EXPIRY_ISO);
    expect(Exit.isFailure(expiredExit)).toBe(true);
  });
});
