import { listPackingQueue, markOrderReadyToPack } from "../domain/packing.ts";
import { BrandId, CategoryId, OrderEventId, PaymentId, ProductId } from "@amerik/contracts";
import { Database, schema } from "@amerik/db";
import { LEGACY_TABLES, testDatabase } from "@amerik/db/testing";
import { asc, eq, gte } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { describe, expect, it } from "vite-plus/test";

import { MIRROR_ACTOR, runLegacyOrderMirror } from "./legacy-mirror.ts";

const { brands, categories, customers, orderEvents, orders, payments, products, slugHistory } =
  schema;

const { legacyOrderLines } = schema;

const FIXED_DATE = DateTime.toDateUtc(DateTime.makeUnsafe("2026-12-01T08:00:00Z"));

const BRAND_ID = BrandId.make("01940000-0100-7123-8000-000000000001");

const CATEGORY_ID = CategoryId.make("01940000-0101-7123-8000-000000000001");

const DIRECT_PRODUCT_ID = ProductId.make("01940000-0102-7123-8000-000000000001");

const HISTORY_PRODUCT_ID = ProductId.make("01940000-0102-7123-8000-000000000002");

const MOM_EVENT_ID = OrderEventId.make("01940000-0103-7123-8000-000000000001");

const DECISION_EVENT_ID = OrderEventId.make("01940000-0103-7123-8000-000000000002");

const EXISTING_PAYMENT_ID = PaymentId.make("01940000-0104-7123-8000-000000000001");

const PRODUCT_TABLE = `CREATE TABLE public.ecom_vit_product (
    id integer PRIMARY KEY,
    slug text NOT NULL UNIQUE
  )`;

const SEED_LEGACY_DATA_STATEMENTS = [
  `INSERT INTO public.ecom_vit_customer (id, phone, address, created_at, deleted_at) VALUES
    (101, '99110001', 'Khan-Uul 11', '2026-12-01 05:00:00', NULL),
    (102, '99110002', 'Bayangol 4', '2026-12-01 05:30:00', NULL)`,
  `INSERT INTO public.ecom_vit_product (id, slug) VALUES
    (501, 'magnesium-glycinate-120'),
    (502, 'old-vit-d3-k2-240'),
    (503, 'discontinued-zinc-60')`,
  `INSERT INTO public.ecom_vit_order
    (id, order_number, customer_phone, status, delivery_provider, address, notes, total, created_at, updated_at, deleted_at)
  VALUES
    (1001, 'ORD1001', '99110001', 'pending', 'tu-delivery', 'Khan-Uul 11 apt 5', 'Ring doorbell', 51000, '2026-12-01 06:00:00', '2026-12-01 06:05:00', NULL),
    (1002, 'ORD1002', '99110002', 'pending', 'self', 'Bayangol 4 entrance 2', NULL, 125000, '2026-12-02 07:00:00', '2026-12-02 07:00:00', NULL),
    (1003, 'ORD1003', '99110001', 'pending', 'tu-delivery', 'Deleted address', NULL, 45000, '2026-12-02 08:00:00', '2026-12-02 08:00:00', '2026-12-02 09:00:00')`,
  `INSERT INTO public.ecom_vit_order_detail (id, order_id, product_id, quantity, price, deleted_at) VALUES
    (3001, 1001, 501, 1, 45000, NULL),
    (3002, 1002, 501, 1, 45000, NULL),
    (3003, 1002, 502, 1, 55000, NULL),
    (3004, 1002, 503, 1, 25000, NULL),
    (3005, 1003, 501, 1, 45000, NULL)`,
  `INSERT INTO public.ecom_vit_payment
    (id, order_id, amount, provider, invoice_id, payment_number, status, created_at, updated_at, deleted_at)
  VALUES
    (2001, 1001, 30000, 'qpay', 'qpay-inv-1001-a', 'PAY-1001-A', 'success', '2026-12-01 06:02:00', '2026-12-01 06:03:00', NULL),
    (2002, 1001, 21000, 'transfer', NULL, 'PAY-1001-B', 'success', '2026-12-01 06:04:00', '2026-12-01 06:05:00', NULL),
    (2003, 1001, 51000, 'qpay', 'qpay-inv-failed', 'PAY-1001-FAIL', 'failed', '2026-12-01 06:01:00', '2026-12-01 06:01:00', NULL),
    (2004, 1001, 51000, 'qpay', 'qpay-inv-deleted', 'PAY-1001-DEL', 'success', '2026-12-01 06:00:30', '2026-12-01 06:00:30', '2026-12-01 06:10:00')`,
  `INSERT INTO public.ecom_vit_khan_bank_credit (id, payment_number, fingerprint) VALUES
    (4001, 'PAY-1001-B', 'khan-fp-1001-b')`,
];

const seedCatalogAndLegacy = Effect.fn("LegacyMirrorTest.seedCatalogAndLegacy")(
  function* seedCatalogAndLegacy() {
    const db = yield* Database;

    yield* db.insert(brands).values({
      id: BRAND_ID,
      name: "Synthetic Brand",
      slug: "synthetic-brand",
      createdAt: FIXED_DATE,
    });

    yield* db.insert(categories).values({
      id: CATEGORY_ID,
      name: "Synthetic Category",
      slug: "synthetic-category",
      position: 1,
      createdAt: FIXED_DATE,
    });

    yield* db.insert(products).values([
      {
        id: DIRECT_PRODUCT_ID,
        brandId: BRAND_ID,
        categoryId: CATEGORY_ID,
        line: "Magnesium Glycinate",
        count: 120,
        form: "capsule",
        name: "Magnesium Glycinate 120",
        nameMn: "Магни 120",
        slug: "magnesium-glycinate-120",
        price: 45_000,
        stock: 10,
        createdAt: FIXED_DATE,
      },
      {
        id: HISTORY_PRODUCT_ID,
        brandId: BRAND_ID,
        categoryId: CATEGORY_ID,
        line: "Vitamin D3+K2",
        count: 240,
        form: "softgel",
        name: "Vitamin D3+K2 240",
        nameMn: "Д3+К2 240",
        slug: "vitamin-d3-k2-240",
        price: 55_000,
        stock: 10,
        createdAt: FIXED_DATE,
      },
    ]);

    yield* db.insert(slugHistory).values({
      slug: "old-vit-d3-k2-240",
      productId: HISTORY_PRODUCT_ID,
    });

    yield* Effect.forEach(
      [PRODUCT_TABLE, ...LEGACY_TABLES, ...SEED_LEGACY_DATA_STATEMENTS],
      (statement) => db.$client.unsafe(statement),
    );
  },
);

const withTestDb = <A, E>(effect: Effect.Effect<A, E, Database>) =>
  Effect.runPromise(
    seedCatalogAndLegacy().pipe(Effect.andThen(effect), Effect.provide(testDatabase)),
  );

const shipAsMom = Effect.fn("LegacyMirrorTest.shipAsMom")(function* shipAsMom() {
  const db = yield* Database;
  const [order] = yield* db.select().from(orders).where(eq(orders.legacyId, 1001));

  yield* db.update(orders).set({ status: "shipped" }).where(eq(orders.id, order.id));
  yield* db.insert(orderEvents).values({
    id: MOM_EVENT_ID,
    orderId: order.id,
    type: "shipped",
    actor: "mom@amerikvitamin.mn",
    data: null,
    createdAt: FIXED_DATE,
  });

  return order;
});

describe("legacy-mirror (Postgres 17)", () => {
  it("imports customers, split payments, and resolves legacy lines via direct, slug_history, and null", async () => {
    const result = await withTestDb(
      Effect.gen(function* testInitialMirror() {
        const db = yield* Database;
        const summary = yield* runLegacyOrderMirror();

        const mirroredCustomers = yield* db
          .select()
          .from(customers)
          .orderBy(asc(customers.legacyId));

        const mirroredOrders = yield* db.select().from(orders).orderBy(asc(orders.legacyId));
        const mirroredPayments = yield* db.select().from(payments).orderBy(asc(payments.legacyId));

        const mirroredLines = yield* db
          .select()
          .from(legacyOrderLines)
          .orderBy(asc(legacyOrderLines.legacyOrderNumber), asc(legacyOrderLines.legacySlug));

        return { summary, mirroredCustomers, mirroredOrders, mirroredPayments, mirroredLines };
      }),
    );

    expect(result.summary).toEqual({
      customersUpserted: 2,
      ordersInserted: 2,
      ordersUpdated: 0,
      ordersPreserved: 0,
      paymentsInserted: 2,
      linesInserted: 4,
      unresolvedLines: 1,
    });

    expect(result.mirroredCustomers.map((row) => row.phone)).toEqual(["99110001", "99110002"]);

    expect(result.mirroredOrders.map((row) => row.legacyId)).toEqual([1001, 1002]);
    expect(result.mirroredOrders.map((row) => row.legacyNumber)).toEqual(["ORD1001", "ORD1002"]);
    expect(result.mirroredOrders[0]?.status).toBe("paid");
    expect(result.mirroredOrders[0]?.terms).toBe("prepay");
    expect(result.mirroredOrders[0]?.source).toBe("web");
    expect(result.mirroredOrders[0]?.deliveryFee).toBe(6000);
    expect(result.mirroredOrders[1]?.status).toBe("new");
    expect(result.mirroredOrders[1]?.terms).toBe("cod");
    expect(result.mirroredOrders[1]?.source).toBe("messenger_human");
    expect(result.mirroredOrders[1]?.deliveryFee).toBe(0);

    expect(result.mirroredPayments.map((row) => row.legacyId)).toEqual([2001, 2002]);
    expect(result.mirroredPayments.map((row) => row.legacyNumber)).toEqual([
      "PAY-1001-A",
      "PAY-1001-B",
    ]);
    expect(result.mirroredPayments.map((row) => row.providerRef)).toEqual([
      "qpay-inv-1001-a",
      "khan-fp-1001-b",
    ]);
    expect(result.mirroredPayments.map((row) => row.actor)).toEqual([MIRROR_ACTOR, MIRROR_ACTOR]);

    const order1002Lines = result.mirroredLines.filter(
      (row) => row.legacyOrderNumber === "ORD1002",
    );

    expect(order1002Lines.map((row) => row.legacySlug)).toEqual([
      "discontinued-zinc-60",
      "magnesium-glycinate-120",
      "old-vit-d3-k2-240",
    ]);
    expect(order1002Lines.map((row) => row.productId)).toEqual([
      null,
      DIRECT_PRODUCT_ID,
      HISTORY_PRODUCT_ID,
    ]);
    expect(order1002Lines.every((row) => row.unitCost === null)).toBe(true);
  });

  it("keeps partial payments open and blocks unresolved legacy bags", async () => {
    const result = await withTestDb(
      Effect.gen(function* partial() {
        const db = yield* Database;
        yield* db.$client.unsafe("UPDATE public.ecom_vit_payment SET amount = 100 WHERE id = 2002");
        yield* runLegacyOrderMirror();
        const [partialOrder] = yield* db.select().from(orders).where(eq(orders.legacyId, 1001));
        const { orders: queue } = yield* listPackingQueue();
        const [bag] = queue;
        const ready = yield* Effect.result(markOrderReadyToPack(bag.id, "mom"));

        return { partialOrder, bag, ready };
      }),
    );

    expect(result.partialOrder.status).toBe("new");
    expect(result.bag.lines).toHaveLength(2);
    expect(result.bag.unresolvedLegacyLines.map((line) => line.legacySlug)).toEqual([
      "discontinued-zinc-60",
    ]);
    expect(result.ready._tag).toBe("Failure");
  });

  it("resolves a missing SKU on the next mirror and preserves a human edit on a paid order", async () => {
    await withTestDb(
      Effect.gen(function* resolveLater() {
        const db = yield* Database;
        yield* runLegacyOrderMirror();
        const [paid] = yield* db.select().from(orders).where(eq(orders.legacyId, 1001));
        yield* db.update(orders).set({ notes: "edited" }).where(eq(orders.id, paid.id));
        yield* db.insert(orderEvents).values({
          id: MOM_EVENT_ID,
          orderId: paid.id,
          type: "edited",
          actor: "mom",
          createdAt: FIXED_DATE,
        });

        const [product] = yield* db
          .select()
          .from(products)
          .where(eq(products.id, DIRECT_PRODUCT_ID));

        const zinc = ProductId.make("01940000-0102-7123-8000-000000000003");
        yield* db.insert(products).values({
          ...product,
          id: zinc,
          slug: "discontinued-zinc-60",
          line: "Zinc",
          name: "Zinc",
          nameMn: "Цайр",
        });
        const summary = yield* runLegacyOrderMirror();
        expect(summary.ordersPreserved).toBe(1);
        const [after] = yield* db.select().from(orders).where(eq(orders.id, paid.id));
        expect(after.notes).toBe("edited");
        const queue = yield* listPackingQueue();
        const bag = queue.orders.find((row) => row.legacyNumber === "ORD1002");
        expect(bag?.lines.map((line) => line.productId)).toContain(zinc);
        expect(bag?.unresolvedLegacyLines).toHaveLength(0);
      }),
    );
  });

  it("is idempotent on double run with zero drift and no burned order numbers", async () => {
    const result = await withTestDb(
      Effect.gen(function* testDoubleRunIdempotency() {
        const db = yield* Database;
        const first = yield* runLegacyOrderMirror();

        const numbersAfterFirst = (yield* db
          .select({ number: orders.number })
          .from(orders)
          .orderBy(asc(orders.legacyId))).map((row) => row.number);

        const second = yield* runLegacyOrderMirror();

        const numbersAfterSecond = (yield* db
          .select({ number: orders.number })
          .from(orders)
          .orderBy(asc(orders.legacyId))).map((row) => row.number);

        const paymentCount = (yield* db.select().from(payments)).length;
        const lineCount = (yield* db.select().from(legacyOrderLines)).length;

        return { first, second, numbersAfterFirst, numbersAfterSecond, paymentCount, lineCount };
      }),
    );

    expect(result.first.ordersInserted).toBe(2);
    expect(result.second).toEqual({
      customersUpserted: 0,
      ordersInserted: 0,
      ordersUpdated: 0,
      ordersPreserved: 0,
      paymentsInserted: 0,
      linesInserted: 0,
      unresolvedLines: 1,
    });
    expect(result.numbersAfterSecond).toEqual(result.numbersAfterFirst);
    expect(result.paymentCount).toBe(2);
    expect(result.lineCount).toBe(4);
  });

  it("preserves Admin v5 transitions when Mom ships an order while legacy stays pending", async () => {
    const result = await withTestDb(
      Effect.gen(function* testPreservation() {
        const db = yield* Database;

        yield* runLegacyOrderMirror();

        yield* shipAsMom();

        const second = yield* runLegacyOrderMirror();
        const [afterMirror] = yield* db.select().from(orders).where(eq(orders.legacyId, 1001));

        return { second, statusAfterMirror: afterMirror?.status };
      }),
    );

    expect(result.second.ordersPreserved).toBeGreaterThanOrEqual(1);
    expect(result.second.ordersUpdated).toBe(0);
    expect(result.statusAfterMirror).toBe("shipped");
  });

  it("still mirrors a late legacy payment on a preserved order without reverting status", async () => {
    const result = await withTestDb(
      Effect.gen(function* testLatePaymentOnPreservedOrder() {
        const db = yield* Database;

        yield* runLegacyOrderMirror();

        const order1001 = yield* shipAsMom();

        yield* db.$client.unsafe(`
          INSERT INTO public.ecom_vit_payment
            (id, order_id, amount, provider, invoice_id, payment_number, status, created_at, updated_at, deleted_at)
          VALUES
            (2005, 1001, 1000, 'qpay', 'qpay-inv-late', 'PAY-1001-LATE', 'success', '2026-12-03 06:00:00', '2026-12-03 06:01:00', NULL);
        `);

        const second = yield* runLegacyOrderMirror();
        const [afterMirror] = yield* db.select().from(orders).where(eq(orders.legacyId, 1001));

        const orderPayments = yield* db
          .select()
          .from(payments)
          .where(eq(payments.orderId, order1001.id))
          .orderBy(asc(payments.legacyId));

        return { second, statusAfterMirror: afterMirror?.status, orderPayments };
      }),
    );

    expect(result.second.ordersPreserved).toBeGreaterThanOrEqual(1);
    expect(result.second.paymentsInserted).toBe(1);
    expect(result.statusAfterMirror).toBe("shipped");
    expect(result.orderPayments.map((row) => row.legacyId)).toEqual([2001, 2002, 2005]);
  });

  it("pays a web order the old store settles late, unless a person touched it here", async () => {
    const result = await withTestDb(
      Effect.gen(function* testLatePaidWebOrder() {
        const db = yield* Database;
        const lateOrders = gte(orders.legacyId, 1011);

        yield* db.$client.unsafe(`
          INSERT INTO public.ecom_vit_order
            (id, order_number, customer_phone, status, source, delivery_provider, address, notes, total, created_at, updated_at, deleted_at)
          SELECT id, 'ORD' || id, '99110001', 'created', 'web', 'tu-delivery', 'Khan-Uul 11', NULL, 45000, '2026-12-03 06:00:00', '2026-12-03 06:00:00', NULL
          FROM generate_series(1011, 1015) AS id
        `);
        yield* runLegacyOrderMirror();

        const before = yield* db
          .select()
          .from(orders)
          .where(lateOrders)
          .orderBy(asc(orders.legacyId));

        const [, touched, decided] = before;

        yield* db.insert(orderEvents).values([
          {
            id: MOM_EVENT_ID,
            orderId: touched.id,
            type: "edited",
            actor: "mom@amerikvitamin.mn",
            createdAt: FIXED_DATE,
          },
          {
            id: DECISION_EVENT_ID,
            orderId: decided.id,
            type: "cancelled",
            actor: "legacy-import",
            data: { legacyStatus: "pending" },
            createdAt: FIXED_DATE,
          },
        ]);

        yield* db.$client.unsafe(`
          INSERT INTO public.ecom_vit_payment
            (id, order_id, amount, provider, invoice_id, payment_number, status, created_at, updated_at, deleted_at)
          SELECT id + 1000, id, 45000, 'qpay', 'qpay-inv-' || id, 'PAY-' || id, 'success', '2026-12-04 06:00:00', '2026-12-04 06:00:00', NULL
          FROM generate_series(1011, 1014) AS id
        `);
        yield* db.$client.unsafe(
          "UPDATE public.ecom_vit_order SET status = 'pending' WHERE id BETWEEN 1011 AND 1013",
        );

        const second = yield* runLegacyOrderMirror();
        const third = yield* runLegacyOrderMirror();

        const after = yield* db
          .select()
          .from(orders)
          .where(lateOrders)
          .orderBy(asc(orders.legacyId));

        return {
          before: before.map((row) => row.status),
          updated: [second.ordersUpdated, third.ordersUpdated],
          after: after.map((row) => row.status),
        };
      }),
    );

    expect(result).toEqual({
      before: ["cancelled", "cancelled", "cancelled", "cancelled", "cancelled"],
      updated: [2, 0],
      after: ["paid", "cancelled", "cancelled", "paid", "cancelled"],
    });
  });

  it("skips a legacy payment when shop.payments already has the same provider_ref", async () => {
    const result = await withTestDb(
      Effect.gen(function* testProviderRefConflict() {
        const db = yield* Database;

        yield* runLegacyOrderMirror();

        const [order1001] = yield* db.select().from(orders).where(eq(orders.legacyId, 1001));

        yield* db.insert(payments).values({
          id: EXISTING_PAYMENT_ID,
          orderId: order1001.id,
          amount: 1000,
          method: "qpay",
          providerRef: "qpay-inv-already-recorded",
          actor: "qpay-webhook",
          legacyId: null,
          legacyNumber: null,
          createdAt: FIXED_DATE,
        });

        yield* db.$client.unsafe(`
          INSERT INTO public.ecom_vit_payment
            (id, order_id, amount, provider, invoice_id, payment_number, status, created_at, updated_at, deleted_at)
          VALUES
            (2006, 1001, 1000, 'qpay', 'qpay-inv-already-recorded', 'PAY-1001-DUP', 'success', '2026-12-03 07:00:00', '2026-12-03 07:01:00', NULL)
        `);

        const second = yield* runLegacyOrderMirror();

        const orderPayments = yield* db
          .select()
          .from(payments)
          .where(eq(payments.orderId, order1001.id));

        return { second, paymentCount: orderPayments.length };
      }),
    );

    expect(result.second.paymentsInserted).toBe(0);
    expect(result.paymentCount).toBe(3);
  });

  it("reads explicit source, keeps orphan orders via LEFT JOIN, and stops flipping old pending to delivered", async () => {
    const result = await withTestDb(
      Effect.gen(function* testHazardFixes() {
        const db = yield* Database;

        yield* db.$client.unsafe(`
          INSERT INTO public.ecom_vit_order
            (id, order_number, customer_phone, status, source, delivery_provider, address, notes, total, created_at, updated_at, deleted_at)
          VALUES
            (1004, 'ORD1004', '99110001', 'pending', 'admin', 'self', 'Admin COD with fee', NULL, 52000, '2026-12-03 06:00:00', '2026-12-03 06:00:00', NULL),
            (1005, 'ORD1005', '88001122', 'pending', 'messenger', 'self', 'Orphan customer addr', NULL, 52000, '2026-12-03 07:00:00', '2026-12-03 07:00:00', NULL),
            (1006, 'ORD1006', '99110002', 'pending', 'web', 'tu-delivery', 'Old unpaid pending', NULL, 52000, '2026-09-01 06:00:00', '2026-09-01 06:00:00', NULL),
            (1007, 'ORD1007', 'badphone', 'pending', 'admin', 'self', 'Invalid phone orphan', NULL, 45000, '2026-09-02 06:00:00', '2026-09-02 06:00:00', NULL)
        `);

        yield* db.$client.unsafe(`
          INSERT INTO public.ecom_vit_order_detail (id, order_id, product_id, quantity, price, deleted_at) VALUES
            (3006, 1004, 501, 1, 45000, NULL),
            (3007, 1005, 501, 1, 45000, NULL),
            (3008, 1006, 501, 1, 45000, NULL),
            (3009, 1007, 501, 1, 45000, NULL)
        `);

        const first = yield* runLegacyOrderMirror();
        const second = yield* runLegacyOrderMirror();

        const mirroredOrders = yield* db.select().from(orders).orderBy(asc(orders.legacyId));
        const allCustomers = yield* db.select().from(customers).orderBy(asc(customers.phone));

        return { first, second, mirroredOrders, allCustomers };
      }),
    );

    const byLegacyId = new Map(result.mirroredOrders.map((row) => [row.legacyId, row]));

    const adminOrder = byLegacyId.get(1004);
    expect(adminOrder?.source).toBe("messenger_human");
    expect(adminOrder?.terms).toBe("cod");
    expect(adminOrder?.deliveryFee).toBe(7000);

    const orphanOrder = byLegacyId.get(1005);
    expect(orphanOrder).toBeDefined();
    expect(orphanOrder?.source).toBe("messenger_bot");
    expect(orphanOrder?.terms).toBe("cod");
    expect(orphanOrder?.customerId).not.toBeNull();

    const fallbackCustomer = result.allCustomers.find((row) => row.phone === "88001122");
    expect(fallbackCustomer).toBeDefined();
    expect(orphanOrder?.customerId).toBe(fallbackCustomer?.id);

    const oldPending = byLegacyId.get(1006);
    expect(oldPending?.status).toBe("new");
    expect(oldPending?.source).toBe("web");
    expect(oldPending?.terms).toBe("prepay");

    const invalidPhoneOrder = byLegacyId.get(1007);
    expect(invalidPhoneOrder).toBeDefined();
    expect(invalidPhoneOrder?.customerId).toBeNull();
    expect(invalidPhoneOrder?.status).toBe("new");

    expect(result.second.ordersInserted).toBe(0);
    expect(result.second.customersUpserted).toBe(0);
  });
});
