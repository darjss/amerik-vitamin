import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { OrderId, OrderNumber, ProductId, StockMoveId } from "./ids.ts";
import { StockMoveReason, Tugrik } from "./order.ts";

export const IMAGE_HOST = "img.amerikvitamin.mn";

export const ProductForm = Schema.Literals([
  "softgel",
  "capsule",
  "tablet",
  "chewable",
  "gummy",
  "lozenge",
  "powder",
  "liquid",
  "drops",
  "other",
]);

export type ProductForm = typeof ProductForm.Type;

export const LabelFact = Schema.Struct({
  name: Schema.String,
  amount: Schema.String,
  dailyValue: Schema.NullOr(Schema.String),
});

export type LabelFact = typeof LabelFact.Type;

export const ProductLabel = Schema.Struct({
  servingSize: Schema.String,
  facts: Schema.Array(LabelFact),
  otherIngredients: Schema.Array(Schema.String),
  allergens: Schema.Array(Schema.String),
  freeOf: Schema.Array(Schema.String),
  suggestedUse: Schema.NullOr(Schema.String),
  warnings: Schema.NullOr(Schema.String),
  certifications: Schema.Array(Schema.String),
  source: Schema.String,
});

export type ProductLabel = typeof ProductLabel.Type;

export const CountStock = Schema.Struct({
  productId: ProductId,
  counted: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  note: Schema.optional(Schema.String),
});

export type CountStock = typeof CountStock.Type;

export const ReceiveStock = Schema.Struct({
  productId: ProductId,
  received: Schema.Int.check(Schema.isGreaterThan(0)),
  note: Schema.optional(Schema.String),
});

export type ReceiveStock = typeof ReceiveStock.Type;

export const SetPrice = Schema.Struct({ productId: ProductId, price: Tugrik });

export type SetPrice = typeof SetPrice.Type;

export const ArchiveProduct = Schema.Struct({ productId: ProductId, archived: Schema.Boolean });

export type ArchiveProduct = typeof ArchiveProduct.Type;

export const NameProduct = Schema.Struct({
  productId: ProductId,
  names: Schema.Array(
    Schema.String.check(Schema.isTrimmed(), Schema.isMinLength(1), Schema.isMaxLength(60)),
  ).check(Schema.isMaxLength(20)),
});

export type NameProduct = typeof NameProduct.Type;

export const CutoutCharm = Schema.Literals(["fish", "sun", "orange", "crystal", "bolt", "moon"]);

export type CutoutCharm = typeof CutoutCharm.Type;

export const CutoutSide = Schema.Literals(["left", "right"]);

export const PhotoCutout = Schema.Struct({
  image: Schema.String.check(Schema.isStartingWith("https://")),
  charm: Schema.NullOr(CutoutCharm),
  side: CutoutSide,
});

export type PhotoCutout = typeof PhotoCutout.Type;

export const SaveCutout = Schema.Struct({
  photo: Schema.String.check(Schema.isStartingWith("https://")),
  cutout: Schema.NullOr(PhotoCutout),
});

export type SaveCutout = typeof SaveCutout.Type;

export const StockMove = Schema.Struct({
  id: StockMoveId,
  change: Schema.Int,
  reason: StockMoveReason,
  note: Schema.NullOr(Schema.String),
  actor: Schema.String,
  createdAt: Schema.Date,
  orderId: Schema.NullOr(OrderId),
  orderNumber: Schema.NullOr(OrderNumber),
});

export type StockMove = typeof StockMove.Type;

export const ProductDetail = Schema.Struct({
  id: ProductId,
  name: Schema.String,
  nameMn: Schema.String,
  brand: Schema.String,
  category: Schema.String,
  categorySlug: Schema.String,
  potency: Schema.NullOr(Schema.String),
  count: Schema.Int,
  form: ProductForm,
  flavor: Schema.NullOr(Schema.String),
  base: Schema.NullOr(Schema.String),
  price: Schema.Int,
  stock: Schema.NullOr(Schema.Int),
  weightGrams: Schema.NullOr(Schema.Int),
  asin: Schema.NullOr(Schema.String),
  gtin: Schema.NullOr(Schema.String),
  images: Schema.Array(Schema.String),
  description: Schema.NullOr(Schema.String),
  label: Schema.NullOr(ProductLabel),
  servingSize: Schema.NullOr(Schema.Int),
  servings: Schema.NullOr(Schema.Int),
  dailyUnits: Schema.NullOr(Schema.Int),
  active: Schema.Boolean,
  archivedAt: Schema.NullOr(Schema.Date),
  twinProductIds: Schema.Array(ProductId),
  sold30: Schema.Int,
  moves: Schema.Array(StockMove),
});

export type ProductDetail = typeof ProductDetail.Type;

export const ProductRow = Schema.Struct({
  id: ProductId,
  name: Schema.String,
  nameMn: Schema.String,
  brand: Schema.String,
  count: Schema.Int,
  form: ProductForm,
  image: Schema.NullOr(Schema.String),
  price: Schema.Int,
  cost: Schema.NullOr(Schema.Int),
  stock: Schema.NullOr(Schema.Int),
  sold30: Schema.Int,
  archivedAt: Schema.NullOr(Schema.Date),
});

export type ProductRow = typeof ProductRow.Type;

export const ProductView = Schema.Literals(["attention", "top", "all", "archived", "to_order"]);

export type ProductView = typeof ProductView.Type;

export const ProductSort = Schema.Literals(["name", "sold", "stock", "cheap", "expensive"]);

export type ProductSort = typeof ProductSort.Type;

export const BrowseProducts = Schema.Struct({
  view: ProductView,
  query: Schema.optional(Schema.String.check(Schema.isMaxLength(100))),
  brand: Schema.optional(Schema.String),
  category: Schema.optional(Schema.String),
  ids: Schema.optional(Schema.Array(ProductId)),
  sort: Schema.optional(ProductSort),
  limit: Schema.Int.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(5000)),
});

export type BrowseProducts = typeof BrowseProducts.Type;

export const ProductList = Schema.Struct({
  products: Schema.Array(ProductRow),
  total: Schema.Int,
  counts: Schema.Struct({
    attention: Schema.Int,
    top: Schema.Int,
    all: Schema.Int,
    archived: Schema.Int,
  }),
});

export type ProductList = typeof ProductList.Type;

export class ProductUnavailable extends Schema.TaggedError<
  ProductUnavailable,
  { readonly brand: unique symbol }
>()("ProductUnavailable", { productId: ProductId }) {}

export class DuplicateProduct extends Schema.TaggedError<
  DuplicateProduct,
  { readonly brand: unique symbol }
>()("DuplicateProduct", {
  productId: ProductId,
}) {}

export const DraftId = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)).pipe(
  Schema.brand("DraftId"),
);

export type DraftId = typeof DraftId.Type;

export class DraftNotFound extends Schema.TaggedError<
  DraftNotFound,
  { readonly brand: unique symbol }
>()("DraftNotFound", {
  draftId: DraftId,
}) {}

export class InvalidImage extends Schema.TaggedError<
  InvalidImage,
  { readonly brand: unique symbol }
>()("InvalidImage", {
  reason: Schema.Literals(["empty", "too_large", "unsupported_type", "invalid_base64"]),
}) {}

export const UploadProductImage = Schema.Struct({
  data: Schema.String.check(Schema.isMinLength(16), Schema.isMaxLength(14_000_000)),
});

export type UploadProductImage = typeof UploadProductImage.Type;

export const CatalogOptions = Schema.Struct({
  brands: Schema.Array(Schema.String),
  categories: Schema.Array(Schema.Struct({ slug: Schema.String, name: Schema.String })),
});

export type CatalogOptions = typeof CatalogOptions.Type;

const PhotoJpeg = Schema.String.check(Schema.isMinLength(100), Schema.isMaxLength(4_000_000));

export const AmazonSource = Schema.TaggedStruct("amazon", {
  url: Schema.String.check(Schema.isMaxLength(2000)),
});

export const PhotoSource = Schema.TaggedStruct("photo", { jpeg: PhotoJpeg });

export const DraftSource = Schema.Union([AmazonSource, PhotoSource]);

export type DraftSource = typeof DraftSource.Type;

const ProductFields = {
  brand: Schema.String,
  category: Schema.String,
  line: Schema.String,
  potency: Schema.NullOr(Schema.String),
  count: Schema.Int,
  form: ProductForm,
  flavor: Schema.NullOr(Schema.String),
  base: Schema.NullOr(Schema.String),
  name: Schema.String,
  nameMn: Schema.String,
  servingSize: Schema.NullOr(Schema.Int),
  servings: Schema.NullOr(Schema.Int),
  dailyUnits: Schema.NullOr(Schema.Int),
  description: Schema.String,
  images: Schema.Array(Schema.String),
  asin: Schema.NullOr(Schema.String),
  gtin: Schema.NullOr(Schema.String),
  label: Schema.NullOr(ProductLabel),
};

export const ProductDraft = Schema.Struct({
  ...ProductFields,
  amazonUrl: Schema.NullOr(Schema.String),
  amazonTitle: Schema.NullOr(Schema.String),
  amazonCents: Schema.NullOr(Schema.Int),
  photoOnly: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  bannedWords: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
  note: Schema.String,
});

export type ProductDraft = typeof ProductDraft.Type;

export const priceFromAmazon = (cents: number) => {
  const raw = 3544 * (cents / 100) + 54_205;
  const bounded = Math.min(500_000, Math.max(40_000, raw));

  return Math.round(bounded / 5000) * 5000;
};

export const DraftState = Schema.Union([
  Schema.TaggedStruct("running", {}),
  Schema.TaggedStruct("ready", { draft: ProductDraft, existing: Schema.NullOr(ProductId) }),
  Schema.TaggedStruct("failed", { reason: Schema.Literals(["not_a_product_page", "failed"]) }),
]);

export type DraftState = typeof DraftState.Type;

const Trimmed = Schema.String.check(Schema.isTrimmed(), Schema.isMinLength(1));

export const NewProduct = Schema.Struct({
  ...ProductFields,
  brand: Trimmed,
  line: Trimmed,
  name: Trimmed,
  nameMn: Trimmed,
  count: Schema.Int.check(Schema.isGreaterThan(0)),
  description: Schema.NullOr(Schema.String),
  price: Tugrik.check(Schema.isGreaterThan(0)),
  stock: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});

export type NewProduct = typeof NewProduct.Type;

export const UpdateProduct = Schema.Struct({
  productId: ProductId,
  name: Trimmed,
  nameMn: Trimmed,
  brand: Trimmed,
  category: Trimmed,
  potency: Schema.NullOr(Schema.String),
  count: Schema.Int.check(Schema.isGreaterThan(0)),
  form: ProductForm,
  flavor: Schema.NullOr(Schema.String),
  base: Schema.NullOr(Schema.String),
  description: Schema.NullOr(Schema.String),
  images: Schema.Array(Schema.String),
  weightGrams: Schema.NullOr(Schema.Int.check(Schema.isGreaterThan(0))),
  gtin: Schema.NullOr(Schema.String),
  asin: Schema.NullOr(Schema.String),
  servingSize: Schema.NullOr(Schema.Int),
  servings: Schema.NullOr(Schema.Int),
  dailyUnits: Schema.NullOr(Schema.Int),
  active: Schema.Boolean,
  label: Schema.optional(Schema.NullOr(ProductLabel)),
  twinProductIds: Schema.optional(Schema.Array(ProductId)),
});

export type UpdateProduct = typeof UpdateProduct.Type;
