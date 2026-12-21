import * as Schema from "effect/Schema";

import { ProductId } from "./ids.ts";

export const LOW_STOCK = 3;

export const stockLevel = (stock: number | null) =>
  stock === null ? "unknown" : stock <= 0 ? "out" : stock <= LOW_STOCK ? "low" : "ok";

export type StockLevel = ReturnType<typeof stockLevel>;

const ProductCard = Schema.Struct({
  productId: ProductId,
  name: Schema.String,
  brand: Schema.String,
  count: Schema.Int,
  image: Schema.NullOr(Schema.String),
});

export const Home = Schema.Struct({
  paidToday: Schema.Int,
  codToCollect: Schema.Int,
  codOrders: Schema.Int,
  toShip: Schema.Int,
  toShipPieces: Schema.Int,
  awaitingPayment: Schema.Int,
  shelf: Schema.Array(Schema.Struct({ ...ProductCard.fields, quantity: Schema.Int })),
  lowStock: Schema.Array(Schema.Struct({ ...ProductCard.fields, stock: Schema.Int })),
});

export type Home = typeof Home.Type;
