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
  ProductId,
  ReceiveBatch,
  ShopProduct,
  SupplierOrderInput,
} from "@amerik/contracts";
import { Database, dieOnDatabaseError, moveStock, schema, transaction } from "@amerik/db";
import { and, asc, between, eq, inArray, isNull, lt, lte } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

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

      const [selectedRow] = yield* db
        .insert(supplierOrders)
        .values({
          id: yield* newId(SupplierOrderId),
          number: order.number,
          orderedOn: order.orderedOn,
          totalCents,
        })
        .onConflictDoUpdate({
          target: supplierOrders.number,
          set: { orderedOn: order.orderedOn, totalCents: totalCents ?? undefined },
        })
        .returning({ id: supplierOrders.id });

      const row = yield* selectedRow === undefined
        ? Effect.die(`importSupplierOrders: ${order.number}`)
        : Effect.succeed(selectedRow);

      for (const [asin, line] of lines) {
        const productId = productOf.get(asin) ?? null;

        yield* db
          .insert(supplierOrderLines)
          .values({ orderId: row.id, asin, ...line, unitCostCents, productId })
          .onConflictDoUpdate({
            target: [supplierOrderLines.orderId, supplierOrderLines.asin],
            set: {
              ...line,
              unitCostCents: unitCostCents ?? undefined,
              productId: productId ?? undefined,
            },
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
  Option.fromNullishOr(line.product).pipe(
    Option.map(({ images, ...product }) => ({
      ...product,
      brand: line.brand ?? "",
      image: images[0] ?? null,
    })),
    Option.getOrNull,
  );

const openUnits = (line: { qty: number; received: number; closedAt: Date | null }) =>
  line.closedAt === null ? line.qty - line.received : 0;

const loadBatches = Effect.fn("loadBatches")(function* loadBatches() {
  const db = yield* Database;

  const days = yield* db
    .select({ day: supplierOrders.orderedOn })
    .from(supplierOrders)
    .groupBy(supplierOrders.orderedOn)
    .orderBy(asc(supplierOrders.orderedOn))
    .pipe(dieOnDatabaseError);

  return batchesOf(days.map((row) => row.day));
});

const findBatch = Effect.fn("findBatch")(function* findBatch(batch: string) {
  const found = (yield* loadBatches()).find((range) => range.from === batch);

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
      expiryDate: supplierOrderLines.expiryDate,
      quarantinedQty: supplierOrderLines.quarantinedQty,
      landedCostTugrik: supplierOrderLines.landedCostTugrik,
      fxRate: supplierOrders.fxRate,
      shippingUsdCents: supplierOrders.shippingUsdCents,
      weightGrams: products.weightGrams,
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
  const fxRate = lines.findLast((line) => line.fxRate !== null)?.fxRate ?? null;

  const shippingUsdCents =
    lines.findLast((line) => line.shippingUsdCents !== null)?.shippingUsdCents ?? null;

  return {
    from,
    to,
    fxRate,
    shippingUsdCents,
    products: [...grouped].map((group) => {
      const [first] = group;
      const { asin, title } = first;
      const cost = group.findLast((line) => line.unitCostCents !== null)?.unitCostCents ?? null;
      const expiryDate = group.findLast((line) => line.expiryDate !== null)?.expiryDate ?? null;

      const landedCostTugrik =
        group.findLast((line) => line.landedCostTugrik !== null)?.landedCostTugrik ?? null;

      return {
        product: shopProduct(first),
        asin,
        title,
        ordered: group.reduce((total, line) => total + line.qty, 0),
        expected: group.reduce((total, line) => total + openUnits(line), 0),
        received: group.reduce((total, line) => total + line.received, 0),
        unitCostCents: cost,
        suggestedPrice: cost === null ? null : priceFromAmazon(cost),
        weightGrams: first.product === null ? null : first.weightGrams,
        expiryDate,
        quarantinedQty: group.reduce((total, line) => total + line.quarantinedQty, 0),
        landedCostTugrik,
      };
    }),
  };
});

const freezeLandedCosts = Effect.fn("freezeLandedCosts")(function* freezeLandedCosts(
  { from, to }: { readonly from: string; readonly to: string },
  onlyProductId?: ProductId,
) {
  const db = yield* Database;

  const lines = yield* db
    .select({
      orderId: supplierOrderLines.orderId,
      asin: supplierOrderLines.asin,
      productId: supplierOrderLines.productId,
      qty: supplierOrderLines.qty,
      received: supplierOrderLines.received,
      unitCostCents: supplierOrderLines.unitCostCents,
      landedCostTugrik: supplierOrderLines.landedCostTugrik,
      fxRate: supplierOrders.fxRate,
      shippingUsdCents: supplierOrders.shippingUsdCents,
      weightGrams: products.weightGrams,
    })
    .from(supplierOrderLines)
    .innerJoin(supplierOrders, eq(supplierOrders.id, supplierOrderLines.orderId))
    .leftJoin(products, eq(products.id, supplierOrderLines.productId))
    .where(between(supplierOrders.orderedOn, from, to))
    .orderBy(
      asc(supplierOrders.orderedOn),
      asc(supplierOrders.number),
      asc(supplierOrderLines.asin),
    );

  const freightCents =
    lines.findLast((line) => line.shippingUsdCents !== null)?.shippingUsdCents ?? null;

  const batchGrams = lines.every((line) => line.weightGrams !== null)
    ? lines.reduce((grams, line) => grams + (line.weightGrams ?? 0) * line.qty, 0)
    : null;

  const freightShareCents = (weightGrams: number | null) =>
    freightCents === 0
      ? 0
      : freightCents === null || batchGrams === null || weightGrams === null
        ? null
        : (freightCents * weightGrams) / batchGrams;

  const frozen = lines.flatMap(({ orderId, asin, productId, ...line }) => {
    const share = freightShareCents(line.weightGrams);

    const landedCostTugrik =
      line.unitCostCents === null || line.fxRate === null || share === null
        ? 0
        : Math.round(((line.unitCostCents + share) / 100) * line.fxRate);

    return productId !== null &&
      (onlyProductId === undefined || onlyProductId === productId) &&
      line.received > 0 &&
      line.landedCostTugrik === null &&
      landedCostTugrik > 0
      ? [{ orderId, asin, productId, landedCostTugrik }]
      : [];
  });

  yield* Effect.forEach(
    frozen,
    ({ orderId, asin, productId, landedCostTugrik }) =>
      Effect.gen(function* freezeLine() {
        yield* db
          .update(supplierOrderLines)
          .set({ landedCostTugrik })
          .where(and(eq(supplierOrderLines.orderId, orderId), eq(supplierOrderLines.asin, asin)));
        yield* db
          .update(products)
          .set({ cost: landedCostTugrik })
          .where(eq(products.id, productId));
      }),
    { discard: true },
  );
});

const lockBatchProducts = Effect.fn("lockBatchProducts")(function* lockBatchProducts(
  { from, to }: { readonly from: string; readonly to: string },
  productId: ProductId,
) {
  const db = yield* Database;

  const inBatch = yield* db
    .select({ productId: supplierOrderLines.productId })
    .from(supplierOrderLines)
    .innerJoin(supplierOrders, eq(supplierOrders.id, supplierOrderLines.orderId))
    .where(between(supplierOrders.orderedOn, from, to));

  const locked = yield* db
    .select({ id: products.id, stock: products.stock })
    .from(products)
    .where(
      inArray(products.id, [
        productId,
        ...inBatch.flatMap((line) => (line.productId === null ? [] : [line.productId])),
      ]),
    )
    .orderBy(asc(products.id))
    .for("update");

  return locked.find(({ id }) => id === productId);
});

export const receiveBatch = Effect.fn("receiveBatch")(function* receiveBatch(
  input: ReceiveBatch,
  actor: string,
) {
  const db = yield* Database;
  const batches = yield* loadBatches();
  const { from, to } = yield* findBatch(input.batch);
  const beforeProduct = yield* lockBatchProducts({ from, to }, input.productId);

  yield* input.weightGrams === undefined
    ? Effect.void
    : db
        .update(products)
        .set({ weightGrams: input.weightGrams })
        .where(eq(products.id, input.productId));

  const open = yield* db
    .select({
      orderId: supplierOrderLines.orderId,
      asin: supplierOrderLines.asin,
      qty: supplierOrderLines.qty,
      received: supplierOrderLines.received,
      quarantinedQty: supplierOrderLines.quarantinedQty,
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

  const quarantinedTotal = Math.min(input.received, input.quarantinedQty ?? 0);
  const sellableReceived = input.received - quarantinedTotal;

  const updates: typeof open = [];

  let remaining = input.received;
  let remainingQuarantine = quarantinedTotal;

  for (const line of orderedOpen) {
    const take = Math.min(remaining, line.qty - line.received);
    const takeQuarantine = Math.min(remainingQuarantine, take);
    remaining -= take;
    remainingQuarantine -= takeQuarantine;

    const _pushed =
      take > 0
        ? updates.push({
            ...line,
            received: line.received + take,
            quarantinedQty: line.quarantinedQty + takeQuarantine,
          })
        : undefined;
  }

  const orderIds = [...new Set(updates.map((update) => update.orderId))];

  yield* input.fxRate === undefined || orderIds.length === 0
    ? Effect.void
    : db
        .update(supplierOrders)
        .set({ fxRate: input.fxRate })
        .where(inArray(supplierOrders.id, orderIds));

  yield* input.shippingUsdCents === undefined
    ? Effect.void
    : db
        .update(supplierOrders)
        .set({ shippingUsdCents: input.shippingUsdCents })
        .where(between(supplierOrders.orderedOn, from, to));

  for (const update of updates) {
    yield* db
      .update(supplierOrderLines)
      .set({
        received: update.received,
        quarantinedQty: update.quarantinedQty,
        expiryDate: input.expiryDate,
      })
      .where(
        and(
          eq(supplierOrderLines.orderId, update.orderId),
          eq(supplierOrderLines.asin, update.asin),
        ),
      );
  }

  const olderBatches = batches.filter(
    (older) => older.from < from && updates.some(({ day }) => day >= older.from && day <= older.to),
  );

  yield* Effect.forEach(olderBatches, (older) => freezeLandedCosts(older, input.productId), {
    discard: true,
  });
  yield* freezeLandedCosts({ from, to });

  const moved =
    sellableReceived > 0
      ? yield* moveStock({
          productId: input.productId,
          change: sellableReceived,
          reason: "receipt",
          note:
            quarantinedTotal > 0
              ? `Amazon ${from} (карантин ${quarantinedTotal})`
              : `Amazon ${from}`,
          actor,
        })
      : { stock: beforeProduct?.stock ?? null };

  const nextStock = moved.stock ?? beforeProduct?.stock ?? 0;

  yield* sellableReceived > 0
    ? wakeRestockWaitlist(input.productId, beforeProduct?.stock ?? null, nextStock)
    : Effect.void;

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
