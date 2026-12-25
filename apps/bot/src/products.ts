import { IMAGE_HOST } from "@amerik/contracts";
import type { ProductDetail, ProductId } from "@amerik/contracts";
import * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";

import { findProduct, soldOut } from "./checkout";
import { mnt, productTitle, stockLabel } from "./copy";
import { deliver, step } from "./deliver";
import type { Cause } from "./deliver";
import { Outgoing } from "./zernio";
import type { Card } from "./zernio";

const GALLERY_PHOTOS = 4;

const LABEL_PRODUCTS = 3;

const LABEL_PHOTOS = 2;

const squareImage = (url: string) =>
  url.startsWith(`https://${IMAGE_HOST}/`)
    ? `https://${IMAGE_HOST}/cdn-cgi/image/width=600,height=600,fit=pad,background=white,format=jpeg/${url}`
    : url;

const dose = ({ dailyUnits, servingSize, label }: ProductDetail) => ({
  perDay: dailyUnits ?? "өдрийн тоо байхгүй, шошгын зааврыг дага",
  servingSize: label?.servingSize ?? servingSize,
  directions: label?.suggestedUse ?? "Шошгон дээрх зааврын дагуу ууна",
});

const card = (product: ProductDetail): Card => ({
  title: productTitle(product),
  subtitle: `${mnt(product.price)} · ${stockLabel(product.stock)}`,
  imageUrl: product.images.slice(0, 1).map(squareImage)[0],
  button: soldOut(product)
    ? undefined
    : { title: "Сонгох", payload: `order_product:${product.id}` },
});

export const sendProducts = Effect.fn("bot.sendProducts")(function* sendProducts(
  productIds: ReadonlyArray<ProductId>,
  cause: Cause,
  allPhotos = false,
) {
  const products = Array.getSomes(
    yield* Effect.forEach(productIds, findProduct, { concurrency: 4 }),
  );

  const isSingle = products.length === 1;
  const perProduct = isSingle ? GALLERY_PHOTOS : LABEL_PHOTOS;

  const photos = products
    .filter((product) => (isSingle || allPhotos) && !soldOut(product))
    .slice(0, LABEL_PRODUCTS)
    .flatMap(({ images }) => images.slice(0, allPhotos ? perProduct : 1));

  yield* Match.value({ products: products.length, photos: photos.length }).pipe(
    Match.when({ products: 0 }, () => Effect.void),
    Match.when({ photos: 0 }, () => deliver(Outgoing.Cards({ cards: products.map(card) }), cause)),
    Match.orElse(() =>
      Effect.forEach(
        photos,
        (url, index) =>
          deliver(Outgoing.Photo({ url: squareImage(url) }), step(cause, `photo${index}`)),
        { discard: true },
      ),
    ),
  );

  return products;
});

export const productFacts = (product: ProductDetail) => ({
  id: product.id,
  name: productTitle(product),
  potency: product.potency,
  count: product.count,
  form: product.form,
  price: product.price,
  stock: stockLabel(product.stock),
  dose: dose(product),
  description: product.description,
  facts: product.label?.facts.map(({ name, amount }) => `${name} ${amount}`),
  warnings: product.label?.warnings,
});
