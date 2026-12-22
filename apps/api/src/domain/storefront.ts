import {
  InsufficientStock,
  InvalidOrder,
  newId,
  OrderEventId,
  OrderId,
  type PlaceStoreOrder,
  ProductUnavailable,
  QPayUnavailable,
  StockMoveId,
  StoreProductNotFound,
} from "@amerik/contracts";
import { QPayPort } from "@amerik/core";
import {
  customerByPhone,
  Database,
  dieOnDatabaseError,
  reserveProductStock,
  schema,
  transaction,
} from "@amerik/db";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as Redacted from "effect/Redacted";

import {
  createPaymentLinkInTx,
  createTrackingToken,
  resolvePaymentLink,
} from "../http/payment-links";
import { createQPayInvoice } from "../providers/qpay";
import { sold30ByProduct, sold30Since, sold30Subquery } from "./sold30";
import { loadStoreConfig } from "./store";

const {
  brands,
  categories,
  orderEvents,
  orderLines,
  orders,
  products,
  productTwins,
  slugHistory,
  stockMoves,
} = schema;

const SYNONYM_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["магни", "magnesium"],
  ["д3", "d3"],
  ["омега", "omega"],
  ["б12", "b12"],
  ["цайр", "zinc"],
  ["төмөр", "iron"],
  ["кальци", "calcium"],
  ["коллаген", "collagen"],
  ["витамин", "vitamin"],
  ["пробиотик", "probiotic"],
  ["мелатонин", "melatonin"],
  ["ашваганда", "ashwagandha"],
  ["куркумин", "curcumin"],
  ["биотин", "biotin"],
];

const SYNONYMS = new Map<string, ReadonlyArray<string>>(
  SYNONYM_PAIRS.flatMap(([mn, en]) => [[mn, [en]] as const, [en, [mn]] as const]),
);

const expandQueryTerms = (raw: string): ReadonlyArray<string> => {
  const normalized = raw.trim().toLowerCase();
  const tokens = normalized.split(/\s+/u).filter((token) => token.length > 0);
  const expanded = tokens.flatMap((token) => [token, ...(SYNONYMS.get(token) ?? [])]);

  return [...new Set(expanded)];
};

const cardColumns = {
  id: products.id,
  slug: products.slug,
  brandId: products.brandId,
  brandName: brands.name,
  brandSlug: brands.slug,
  categoryId: products.categoryId,
  categoryName: categories.name,
  categorySlug: categories.slug,
  line: products.line,
  name: products.name,
  nameMn: products.nameMn,
  potency: products.potency,
  form: products.form,
  count: products.count,
  price: products.price,
  stock: products.stock,
  images: products.images,
  flavor: products.flavor,
  base: products.base,
  servingSize: products.servingSize,
  servings: products.servings,
  dailyUnits: products.dailyUnits,
};

const bundleUnitPrice = (basePrice: number, qty: number, bundle2Pct: number, bundle3Pct: number) =>
  qty >= 3
    ? Math.round((basePrice * (100 - bundle3Pct)) / 100)
    : qty === 2
      ? Math.round((basePrice * (100 - bundle2Pct)) / 100)
      : basePrice;

export const listStoreCatalog = Effect.fn("listStoreCatalog")(function* listStoreCatalog() {
  const db = yield* Database;
  const since = yield* sold30Since();
  const sold30 = sold30Subquery(db, since);

  const [productRows, brandRows, categoryRows, twinRows, storeConfig] = yield* Effect.all(
    [
      db
        .select({
          ...cardColumns,
          soldChange: sold30.change,
        })
        .from(products)
        .innerJoin(brands, eq(brands.id, products.brandId))
        .innerJoin(categories, eq(categories.id, products.categoryId))
        .leftJoin(sold30, eq(sold30.productId, products.id))
        .where(and(eq(products.active, true), isNull(products.archivedAt)))
        .orderBy(asc(brands.name), asc(products.name)),
      db
        .select({
          id: brands.id,
          name: brands.name,
          slug: brands.slug,
          logo: brands.logo,
        })
        .from(brands)
        .orderBy(asc(brands.name)),
      db
        .select({
          id: categories.id,
          name: categories.name,
          slug: categories.slug,
          position: categories.position,
        })
        .from(categories)
        .orderBy(asc(categories.position)),
      db
        .select({
          productId: productTwins.productId,
          twinProductId: productTwins.twinProductId,
        })
        .from(productTwins)
        .orderBy(asc(productTwins.priority)),
      loadStoreConfig(),
    ],
    { concurrency: 3 },
  ).pipe(dieOnDatabaseError);

  return {
    products: productRows.map(({ soldChange, images, ...row }) => ({
      ...row,
      images: images.slice(0, 1),
      sold30: Math.max(0, -(soldChange ?? 0)),
    })),
    brands: brandRows,
    categories: categoryRows,
    twins: twinRows,
    storeConfig,
  };
});

export const getStoreProduct = Effect.fn("getStoreProduct")(function* getStoreProduct(
  slug: string,
) {
  const db = yield* Database;

  const [found] = yield* db
    .select({
      ...cardColumns,
      description: products.description,
      gtin: products.gtin,
      label: products.label,
    })
    .from(products)
    .innerJoin(brands, eq(brands.id, products.brandId))
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(and(eq(products.slug, slug), eq(products.active, true), isNull(products.archivedAt)))
    .limit(1)
    .pipe(dieOnDatabaseError);

  return yield* Option.match(Option.fromNullishOr(found), {
    onSome: (product) =>
      Effect.gen(function* loadProduct() {
        const [twinLinks, storeConfig] = yield* Effect.all(
          [
            db
              .select({
                twinProductId: productTwins.twinProductId,
                priority: productTwins.priority,
              })
              .from(productTwins)
              .where(eq(productTwins.productId, product.id))
              .orderBy(asc(productTwins.priority)),
            loadStoreConfig(),
          ],
          { concurrency: 2 },
        ).pipe(dieOnDatabaseError);

        const twinIds = twinLinks.map((row) => row.twinProductId);

        const [twinRows, soldByProduct] = yield* Effect.all(
          [
            twinIds.length === 0
              ? Effect.succeed([])
              : db
                  .select(cardColumns)
                  .from(products)
                  .innerJoin(brands, eq(brands.id, products.brandId))
                  .innerJoin(categories, eq(categories.id, products.categoryId))
                  .where(
                    and(
                      inArray(products.id, twinIds),
                      eq(products.active, true),
                      isNull(products.archivedAt),
                    ),
                  ),
            sold30ByProduct([product.id, ...twinIds]),
          ],
          { concurrency: 2 },
        ).pipe(dieOnDatabaseError);

        const twinById = new Map(twinRows.map((row) => [row.id, row]));

        const orderedTwins = twinIds.flatMap((id) => {
          const row = twinById.get(id);

          return row === undefined
            ? []
            : [{ ...row, images: row.images.slice(0, 1), sold30: soldByProduct.get(row.id) ?? 0 }];
        });

        return {
          _tag: "Product" as const,
          product: { ...product, sold30: soldByProduct.get(product.id) ?? 0 },
          twins: orderedTwins,
          storeConfig,
        };
      }),
    onNone: () =>
      db
        .select({ targetSlug: products.slug })
        .from(slugHistory)
        .innerJoin(products, eq(products.id, slugHistory.productId))
        .where(
          and(eq(slugHistory.slug, slug), eq(products.active, true), isNull(products.archivedAt)),
        )
        .limit(1)
        .pipe(
          dieOnDatabaseError,
          Effect.flatMap(([redirect]) =>
            redirect === undefined
              ? Effect.fail(new StoreProductNotFound({ slug }))
              : Effect.succeed({ _tag: "Redirect" as const, targetSlug: redirect.targetSlug }),
          ),
        ),
  });
});

export const searchStoreProducts = Effect.fn("searchStoreProducts")(function* searchStoreProducts(
  query: string,
) {
  const db = yield* Database;
  const terms = expandQueryTerms(query);
  const since = yield* sold30Since();
  const sold30 = sold30Subquery(db, since);

  const productRows = yield* db
    .select({
      ...cardColumns,
      soldChange: sold30.change,
    })
    .from(products)
    .innerJoin(brands, eq(brands.id, products.brandId))
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(sold30, eq(sold30.productId, products.id))
    .where(and(eq(products.active, true), isNull(products.archivedAt)))
    .pipe(dieOnDatabaseError);

  const matched =
    terms.length === 0
      ? productRows
      : productRows.filter((row) => {
          const haystack = [
            row.name,
            row.nameMn,
            row.slug,
            row.line,
            row.brandName,
            row.categoryName,
          ]
            .join(" ")
            .toLowerCase();

          return terms.some((term) => haystack.includes(term));
        });

  return matched
    .map(({ soldChange, images, ...row }) => ({
      ...row,
      images: images.slice(0, 1),
      sold30: Math.max(0, -(soldChange ?? 0)),
    }))
    .toSorted((a, b) => {
      const aStock = (a.stock ?? 0) > 0 ? 1 : 0;
      const bStock = (b.stock ?? 0) > 0 ? 1 : 0;

      return bStock - aStock || b.sold30 - a.sold30 || a.name.localeCompare(b.name);
    });
});

export const placeStoreOrder = Effect.fn("placeStoreOrder")(function* placeStoreOrder(
  input: PlaceStoreOrder,
  paymentSecret: Redacted.Redacted<string>,
) {
  const db = yield* Database;

  yield* Effect.fail(new InvalidOrder({ reason: "duplicate_line" })).pipe(
    Effect.when(
      Effect.succeed(
        new Set(input.lines.map((line) => line.productId)).size !== input.lines.length,
      ),
    ),
  );

  const config = yield* loadStoreConfig();
  const productIds = input.lines.map((line) => line.productId);

  const found = yield* db
    .select({
      id: products.id,
      price: products.price,
      nameMn: products.nameMn,
      stock: products.stock,
    })
    .from(products)
    .where(
      and(inArray(products.id, productIds), eq(products.active, true), isNull(products.archivedAt)),
    );

  const productById = new Map(found.map((row) => [row.id, row]));

  const pricedLines = yield* Effect.forEach(input.lines, (line) => {
    const row = productById.get(line.productId);

    return row === undefined
      ? Effect.fail<ProductUnavailable | InsufficientStock>(
          new ProductUnavailable({ productId: line.productId }),
        )
      : reserveProductStock(line.productId, line.quantity).pipe(
          Effect.flatMap((reserved) =>
            reserved
              ? Effect.succeed({
                  productId: line.productId,
                  quantity: line.quantity,
                  basePrice: row.price,
                  unitPrice: bundleUnitPrice(
                    row.price,
                    line.quantity,
                    config.bundle2DiscountPct,
                    config.bundle3DiscountPct,
                  ),
                })
              : Effect.fail<ProductUnavailable | InsufficientStock>(
                  new InsufficientStock({
                    productId: line.productId,
                    nameMn: row.nameMn,
                    available: Math.max(0, row.stock ?? 0),
                  }),
                ),
          ),
        );
  });

  const deliveryFee = input.fulfillment === "pickup" ? 0 : config.deliveryFee;

  const discountTotal = pricedLines.reduce(
    (acc, line) => acc + (line.basePrice - line.unitPrice) * line.quantity,
    0,
  );

  const total = pricedLines.reduce(
    (acc, line) => acc + line.unitPrice * line.quantity,
    deliveryFee,
  );

  const customerId = yield* customerByPhone({
    phone: input.phone,
    name: input.name,
    address: input.address,
  });

  const now = DateTime.toDateUtc(yield* DateTime.now);
  const orderId = yield* newId(OrderId);

  const [inserted] = yield* db
    .insert(orders)
    .values({
      id: orderId,
      customerId,
      status: "new",
      terms: "prepay",
      source: "web",
      fulfillment: input.fulfillment,
      address: input.address,
      notes: input.notes,
      deliveryZone: input.deliveryZone,
      deliveryFee,
      total,
      createdAt: now,
    })
    .returning({ number: orders.number });

  const order = yield* Effect.fromNullishOr(inserted).pipe(Effect.orDie);

  yield* db.insert(orderLines).values(
    pricedLines.map((line) => ({
      orderId,
      productId: line.productId,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
    })),
  );

  yield* Effect.forEach(
    pricedLines,
    (line) =>
      Effect.flatMap(newId(StockMoveId), (id) =>
        db.insert(stockMoves).values({
          id,
          productId: line.productId,
          change: -line.quantity,
          reason: "sale",
          orderId,
          actor: "web-guest",
          createdAt: now,
        }),
      ),
    { discard: true },
  );

  yield* db.insert(orderEvents).values({
    id: yield* newId(OrderEventId),
    orderId,
    type: "placed",
    actor: "web-guest",
    createdAt: now,
  });

  const link = yield* createPaymentLinkInTx(orderId, paymentSecret).pipe(
    Effect.catchTag("OrderNotFound", Effect.die),
  );

  const tracking = yield* createTrackingToken(orderId, paymentSecret);

  return {
    orderId,
    number: order.number,
    total,
    deliveryFee,
    discountTotal,
    paymentCode: link.code,
    trackingToken: tracking.token,
    expiresAt: link.expiresAt?.toISOString() ?? null,
  };
}, transaction);

export const createQPayForLink = Effect.fn("createQPayForLink")(function* createQPayForLink(
  code: string,
  paymentSecret: Redacted.Redacted<string>,
) {
  const resolved = yield* resolvePaymentLink(code, paymentSecret);

  yield* Effect.fail(new QPayUnavailable()).pipe(
    Effect.when(Effect.succeed(resolved.order.balance <= 0 || resolved.order.status !== "new")),
  );

  const maybeQPay = yield* Effect.serviceOption(QPayPort);

  const qpay = yield* Option.match(maybeQPay, {
    onNone: () => Effect.fail(new QPayUnavailable()),
    onSome: (service) => Effect.succeed(service),
  });

  const invoice = yield* createQPayInvoice(resolved.order.id).pipe(
    Effect.provideService(QPayPort, qpay),
    Effect.catchTags({
      OrderNotFound: () => Effect.fail(new QPayUnavailable()),
      WrongOrderStatus: () => Effect.fail(new QPayUnavailable()),
      NothingOwed: () => Effect.fail(new QPayUnavailable()),
    }),
  );

  return {
    invoiceId: invoice.invoiceId,
    amount: invoice.amount,
    qrText: invoice.qrText,
    qrImage: invoice.qrImage,
    urls: invoice.urls,
  };
});
