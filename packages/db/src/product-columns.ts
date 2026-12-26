import { and, eq, gte, inArray, isNotNull, ne, or, sql, sum } from "drizzle-orm";

import type { Database } from "./database.ts";
import { brands, categories, orderLines, orders, packingTicks, products } from "./schema.ts";

export const storeCardColumns = {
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

export const productRowColumns = {
  id: products.id,
  name: products.name,
  nameMn: products.nameMn,
  brand: brands.name,
  count: products.count,
  form: products.form,
  images: products.images,
  price: products.price,
  cost: products.cost,
  stock: products.stock,
  archivedAt: products.archivedAt,
};

export const soldOnShelf = (db: typeof Database.Service) =>
  db
    .select({
      productId: orderLines.productId,
      units:
        sql<number>`SUM(CASE WHEN ${packingTicks.bagged} THEN 0 ELSE GREATEST(0, ${orderLines.quantity} - COALESCE(${packingTicks.pickedQty}, 0)) END)`
          .mapWith(Number)
          .as("sold_on_shelf_units"),
    })
    .from(orderLines)
    .innerJoin(orders, eq(orders.id, orderLines.orderId))
    .leftJoin(
      packingTicks,
      and(
        eq(packingTicks.orderId, orderLines.orderId),
        eq(packingTicks.productId, orderLines.productId),
      ),
    )
    .where(and(inArray(orders.status, ["new", "paid"]), isNotNull(orders.stockDeductedAt)))
    .groupBy(orderLines.productId)
    .as("sold_on_shelf");

export const soldSince = (db: typeof Database.Service, since: Date) =>
  db
    .select({
      productId: orderLines.productId,
      units: sum(orderLines.quantity).mapWith(Number).as("sold_units"),
    })
    .from(orderLines)
    .innerJoin(orders, eq(orders.id, orderLines.orderId))
    .where(
      and(
        gte(orders.createdAt, since),
        ne(orders.status, "cancelled"),
        or(ne(orders.status, "new"), ne(orders.terms, "prepay")),
      ),
    )
    .groupBy(orderLines.productId)
    .as("sold30");
