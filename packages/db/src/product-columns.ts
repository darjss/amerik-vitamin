import { and, eq, gte, ne, or, sum } from "drizzle-orm";

import type { Database } from "./database.ts";
import { brands, categories, orderLines, orders, products } from "./schema.ts";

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
