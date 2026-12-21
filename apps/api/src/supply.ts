import {
  BatchNotFound,
  newId,
  NothingOpen,
  priceFromAmazon,
  SupplierOrderId,
} from "@amerik/contracts";
import type {
  BatchStatus,
  CloseBatch,
  ReceiveBatch,
  ShopProduct,
  SupplierOrderInput,
} from "@amerik/contracts";
import { Database, dieOnDatabaseError, moveStock, schema, transaction } from "@amerik/db";
import { and, asc, between, eq, inArray, isNull, lt, lte } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";

import { wakeRestockWaitlist } from "./store";

const { brands, products, supplierOrderLines, supplierOrders } = schema;

export const importSupplierOrders = Effect.fn("importSupplierOrders")(
  function* importSupplierOrders(orders: ReadonlyArray<SupplierOrderInput>) {
    const db = yield* Database;

    const asins = [...new Set(orders.flatMap((order) => order.items.map((item) => item.asin)))];

    const known = yield* db
      .select({ id: products.id, asin: products.asin })
      .from(products)
      .where(inArray(products.asin, asins));

    const productOf = new Map(known.map((product) => [product.asin, product.id]));

    for (const order of orders) {
      const totalCents = order.totalCents === 0 ? null : order.totalCents;

      const lines = new Map<string, { title: string; qty: number }>();

      for (const item of order.items) {
        lines.set(item.asin, {
          title: item.title,
          qty: (lines.get(item.asin)?.qty ?? 0) + item.qty,
        });
      }

      const [only, ...others] = lines.values();

      const unitCostCents =
        only !== undefined && others.length === 0 && totalCents !== null
          ? Math.round(totalCents / only.qty)
          : null;

      const orderUpdate: Partial<typeof supplierOrders.$inferInsert> =
        totalCents === null
          ? { orderedOn: order.orderedOn }
          : { orderedOn: order.orderedOn, totalCents };

      const [selectedRow] = yield* db
        .insert(supplierOrders)
        .values({
          id: yield* newId(SupplierOrderId),
          number: order.number,
          orderedOn: order.orderedOn,
          totalCents,
        })
        .onConflictDoUpdate({ target: supplierOrders.number, set: orderUpdate })
        .returning({ id: supplierOrders.id });

      const row = yield* selectedRow === undefined
        ? Effect.die(`importSupplierOrders: ${order.number}`)
        : Effect.succeed(selectedRow);

      for (const [asin, line] of lines) {
        const productId = productOf.get(asin) ?? null;

        const lineUpdate: Partial<typeof supplierOrderLines.$inferInsert> = { ...line };

        const _setCost =
          unitCostCents !== null ? (lineUpdate.unitCostCents = unitCostCents) : undefined;

        const _setProduct = productId !== null ? (lineUpdate.productId = productId) : undefined;

        yield* db
          .insert(supplierOrderLines)
          .values({ orderId: row.id, asin, ...line, unitCostCents, productId })
          .onConflictDoUpdate({
            target: [supplierOrderLines.orderId, supplierOrderLines.asin],
            set: lineUpdate,
          });
      }
    }
  },
  transaction,
);

const BATCH_GAP = Duration.days(2);

const batchesOf = (days: ReadonlyArray<string>) => {
  const batches: Array<{ from: string; to: string }> = [];

  for (const day of days) {
    const last = batches.at(-1);

    const startsNew =
      last === undefined ||
      Duration.isGreaterThan(
        DateTime.distance(DateTime.makeUnsafe(last.to), DateTime.makeUnsafe(day)),
        BATCH_GAP,
      );

    const _applied = startsNew ? batches.push({ from: day, to: day }) : (last.to = day);
  }

  return batches;
};

const shopProductColumns = {
  product: {
    id: products.id,
    name: products.name,
    nameMn: products.nameMn,
    count: products.count,
    images: products.images,
    price: products.price,
  },
  brand: brands.name,
};

const shopProduct = (line: {
  product: (Omit<ShopProduct, "image" | "brand"> & { images: ReadonlyArray<string> }) | null;
  brand: string | null;
}) =>
  line.product === null
    ? null
    : {
        id: line.product.id,
        name: line.product.name,
        nameMn: line.product.nameMn,
        count: line.product.count,
        price: line.product.price,
        brand: line.brand ?? "",
        image: line.product.images[0] ?? null,
      };

const openUnits = (line: { qty: number; received: number; closedAt: Date | null }) =>
  line.closedAt === null ? line.qty - line.received : 0;

const findBatch = Effect.fn("findBatch")(function* findBatch(batch: string) {
  const db = yield* Database;

  const days = yield* db
    .select({ day: supplierOrders.orderedOn })
    .from(supplierOrders)
    .groupBy(supplierOrders.orderedOn)
    .orderBy(asc(supplierOrders.orderedOn))
    .pipe(dieOnDatabaseError);

  const found = batchesOf(days.map((row) => row.day)).find((range) => range.from === batch);

  return yield* found === undefined
    ? Effect.fail(new BatchNotFound({ batch }))
    : Effect.succeed(found);
});

export const listBatches = Effect.fn("listBatches")(function* listBatches() {
  const db = yield* Database;

  const lines = yield* db
    .select({
      day: supplierOrders.orderedOn,
      orderId: supplierOrderLines.orderId,
      asin: supplierOrderLines.asin,
      qty: supplierOrderLines.qty,
      received: supplierOrderLines.received,
      closedAt: supplierOrderLines.closedAt,
      ...shopProductColumns,
    })
    .from(supplierOrderLines)
    .innerJoin(supplierOrders, eq(supplierOrders.id, supplierOrderLines.orderId))
    .leftJoin(products, eq(products.id, supplierOrderLines.productId))
    .leftJoin(brands, eq(brands.id, products.brandId))
    .orderBy(asc(supplierOrders.orderedOn), asc(supplierOrders.number))
    .pipe(dieOnDatabaseError);

  return batchesOf([...new Set(lines.map((line) => line.day))])
    .toReversed()
    .map(({ from, to }) => {
      const inBatch = lines.filter((line) => line.day >= from && line.day <= to);
      const ordered = inBatch.reduce((total, line) => total + line.qty, 0);
      const received = inBatch.reduce((total, line) => total + line.received, 0);
      const open = inBatch.reduce((total, line) => total + openUnits(line), 0);

      const status: BatchStatus =
        open === 0 ? "arrived" : received === 0 ? "ordered" : "partly_arrived";

      const matched = new Map(
        inBatch.flatMap((line) => {
          const product = shopProduct(line);

          return product === null ? [] : [[product.id, product] as const];
        }),
      );

      return {
        from,
        to,
        orders: new Set(inBatch.map((line) => line.orderId)).size,
        products: new Set(inBatch.map((line) => line.product?.id ?? line.asin)).size,
        ordered,
        received,
        open,
        status,
        photos: [...matched.values()].filter((product) => product.image !== null),
      };
    });
});

export const getBatch = Effect.fn("getBatch")(function* getBatch(batch: string) {
  const db = yield* Database;
  const { from, to } = yield* findBatch(batch);

  const lines = yield* db
    .select({
      asin: supplierOrderLines.asin,
      title: supplierOrderLines.title,
      qty: supplierOrderLines.qty,
      received: supplierOrderLines.received,
      closedAt: supplierOrderLines.closedAt,
      unitCostCents: supplierOrderLines.unitCostCents,
      ...shopProductColumns,
    })
    .from(supplierOrderLines)
    .innerJoin(supplierOrders, eq(supplierOrders.id, supplierOrderLines.orderId))
    .leftJoin(products, eq(products.id, supplierOrderLines.productId))
    .leftJoin(brands, eq(brands.id, products.brandId))
    .where(between(supplierOrders.orderedOn, from, to))
    .orderBy(
      asc(supplierOrders.orderedOn),
      asc(supplierOrders.number),
      asc(supplierOrderLines.asin),
    )
    .pipe(dieOnDatabaseError);

  const grouped = Map.groupBy(lines, (line) => line.product?.id ?? line.asin).values();

  return {
    from,
    to,
    products: [...grouped].map((group) => {
      const [first] = group;
      const { asin, title } = first;
      const cost = group.findLast((line) => line.unitCostCents !== null)?.unitCostCents ?? null;

      return {
        product: shopProduct(first),
        asin,
        title,
        ordered: group.reduce((total, line) => total + line.qty, 0),
        expected: group.reduce((total, line) => total + openUnits(line), 0),
        received: group.reduce((total, line) => total + line.received, 0),
        unitCostCents: cost,
        suggestedPrice: cost === null ? null : priceFromAmazon(cost),
      };
    }),
  };
});

export const receiveBatch = Effect.fn("receiveBatch")(function* receiveBatch(
  input: ReceiveBatch,
  actor: string,
) {
  const db = yield* Database;
  const { from, to } = yield* findBatch(input.batch);

  const open = yield* db
    .select({
      orderId: supplierOrderLines.orderId,
      asin: supplierOrderLines.asin,
      qty: supplierOrderLines.qty,
      received: supplierOrderLines.received,
      day: supplierOrders.orderedOn,
    })
    .from(supplierOrderLines)
    .innerJoin(supplierOrders, eq(supplierOrders.id, supplierOrderLines.orderId))
    .where(
      and(
        eq(supplierOrderLines.productId, input.productId),
        isNull(supplierOrderLines.closedAt),
        lt(supplierOrderLines.received, supplierOrderLines.qty),
        lte(supplierOrders.orderedOn, to),
      ),
    )
    .orderBy(asc(supplierOrders.orderedOn), asc(supplierOrders.number))
    .for("update", { of: supplierOrderLines });

  yield* open.length === 0
    ? Effect.fail(new NothingOpen({ productId: input.productId }))
    : Effect.void;

  const orderedOpen = [
    ...open.filter((line) => line.day >= from),
    ...open.filter((line) => line.day < from),
  ];

  const updates: Array<{
    readonly orderId: SupplierOrderId;
    readonly asin: string;
    readonly received: number;
  }> = [];

  let remaining = input.received;

  for (const line of orderedOpen) {
    const take = Math.min(remaining, line.qty - line.received);
    remaining -= take;

    const _pushed =
      take > 0
        ? updates.push({ orderId: line.orderId, asin: line.asin, received: line.received + take })
        : undefined;
  }

  for (const update of updates) {
    yield* db
      .update(supplierOrderLines)
      .set({ received: update.received })
      .where(
        and(
          eq(supplierOrderLines.orderId, update.orderId),
          eq(supplierOrderLines.asin, update.asin),
        ),
      );
  }

  const [beforeProduct] = yield* db
    .select({ stock: products.stock })
    .from(products)
    .where(eq(products.id, input.productId))
    .for("update");

  const moved = yield* moveStock({
    productId: input.productId,
    change: input.received,
    reason: "receipt",
    note: `Amazon ${from}`,
    actor,
  });

  const nextStock = moved.stock ?? input.received;
  yield* wakeRestockWaitlist(input.productId, beforeProduct?.stock ?? null, nextStock);

  return { received: input.received, stock: nextStock };
}, transaction);

export const closeBatch = Effect.fn("closeBatch")(function* closeBatch(input: CloseBatch) {
  const db = yield* Database;
  const { from, to } = yield* findBatch(input.batch);
  const now = DateTime.toDateUtc(yield* DateTime.now);

  const inBatch = yield* db
    .select({ id: supplierOrders.id })
    .from(supplierOrders)
    .where(between(supplierOrders.orderedOn, from, to))
    .pipe(dieOnDatabaseError);

  const closed = yield* db
    .update(supplierOrderLines)
    .set({ closedAt: now })
    .where(
      and(
        eq(supplierOrderLines.productId, input.productId),
        isNull(supplierOrderLines.closedAt),
        lt(supplierOrderLines.received, supplierOrderLines.qty),
        inArray(
          supplierOrderLines.orderId,
          inBatch.map((order) => order.id),
        ),
      ),
    )
    .returning({ asin: supplierOrderLines.asin })
    .pipe(dieOnDatabaseError);

  yield* closed.length === 0
    ? Effect.fail(new NothingOpen({ productId: input.productId }))
    : Effect.void;
});
