import type { PhotoCutout } from "@amerik/contracts";
import { and, eq, gte, sql, sum } from "drizzle-orm";

import type { Database } from "./database.ts";
import { brands, categories, photoCutouts, products, stockMoves } from "./schema.ts";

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
  cutout: sql<PhotoCutout | null>`(
    SELECT json_build_object(
      'image', ${photoCutouts.image},
      'charm', ${photoCutouts.charm},
      'side', ${photoCutouts.side}
    )
    FROM ${photoCutouts}
    WHERE ${photoCutouts.photo} = ${products.images}[1]
  )`.as("cutout"),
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
      productId: stockMoves.productId,
      change: sum(stockMoves.change).mapWith(Number).as("sold_change"),
    })
    .from(stockMoves)
    .where(and(eq(stockMoves.reason, "sale"), gte(stockMoves.createdAt, since)))
    .groupBy(stockMoves.productId)
    .as("sold30");
