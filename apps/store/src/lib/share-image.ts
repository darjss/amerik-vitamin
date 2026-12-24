import type { StoreProductCard } from "@amerik/contracts";
import { IMAGE_HOST } from "@amerik/sdk/format";

import { STORE_SHARE_IMAGE } from "./seo";
import { countText } from "./store-format";

const FONT = "/share/onest-mn-800.woff2";

const LINE_HEIGHT = 1.1;

const CAPITAL_HEIGHT = 0.7;

const INK = "%23271e14";

const ACCENT = "%239c3c0a";

const WIDE_LETTER = /[ЖМФШЩЮЫжмфшщюыMWmw@%—]/u;

const SLIM_LETTER = /[\s.,:;’|!()\-·fijlrtI1]/u;

const CAPITAL = /\p{Lu}/u;

const letterWidth = (letter: string) =>
  WIDE_LETTER.test(letter)
    ? 0.92
    : SLIM_LETTER.test(letter)
      ? 0.34
      : CAPITAL.test(letter)
        ? 0.74
        : 0.61;

const SHELVES = [
  { art: "/share/shelf-1.jpg", photo: 486, top: 72, lefts: [62] },
  { art: "/share/shelf-2.jpg", photo: 306, top: 272, lefts: [62, 447] },
  { art: "/share/shelf-3.jpg", photo: 306, top: 272, lefts: [62, 447, 832] },
] as const;

type TextBox = {
  readonly text: string;
  readonly width: number;
  readonly height: number;
  readonly sizes: ReadonlyArray<number>;
};

const widthInEms = (text: string) =>
  Array.from(text, letterWidth).reduce((sum, width) => sum + width, 0);

const wrap = (text: string, ems: number) =>
  text
    .split(" ")
    .reduce((wrapped, word) => {
      const line = `${wrapped.slice(wrapped.lastIndexOf("\n") + 1)} ${word}`;

      return `${wrapped}${widthInEms(line) <= ems ? " " : "\n"}${word}`;
    })
    .split("\n");

const fitText = (box: TextBox) => {
  const text = box.text
    .replaceAll("'", "’")
    .replaceAll(/(\d) (?=(?:мг|мкг|г|мл|g|IU|FU)(?:\s|$))/gu, "$1 ");

  const layouts = box.sizes.map((size) => ({
    size,
    lines: wrap(text, box.width / size),
    room: Math.floor(box.height / (size * LINE_HEIGHT)),
  }));

  const fitting = layouts.find(
    ({ size, lines, room }) =>
      lines.length <= room && lines.every((line) => widthInEms(line) <= box.width / size),
  );

  const { size, lines, room } = layouts.at(-1) ?? { size: 40, lines: [], room: 0 };

  return (
    fitting ?? {
      size,
      lines: lines.length > room ? [...lines.slice(0, room - 1), `${lines[room - 1]}…`] : lines,
    }
  );
};

const encodeText = (text: string) =>
  encodeURIComponent(text).replaceAll("(", "%28").replaceAll(")", "%29");

const drawText = (
  origin: string,
  box: TextBox & {
    readonly top: number;
    readonly left: number;
    readonly color: string;
    readonly centred?: boolean;
  },
) => {
  const { lines, size } = fitText(box);
  const inkHeight = size * (CAPITAL_HEIGHT + (lines.length - 1) * LINE_HEIGHT);
  const top = Math.round(box.top + (box.centred ? (box.height - inkHeight) / 2 : 0));

  return `(text='${encodeText(lines.join("\n"))}',font=(url='${origin}${FONT}'),color=${box.color},size=${size},top=${top},left=${box.left})`;
};

const drawPhoto = (url: string, size: number, top: number, left: number) =>
  `(url='${url}',width=${size},height=${size},fit=pad,background=white,top=${top},left=${left})`;

const compose = (origin: string, art: string, layers: ReadonlyArray<string>) =>
  `https://${IMAGE_HOST}/cdn-cgi/image/width=1200,height=630,fit=cover,quality=85,format=jpeg,draw=(${layers.join(",")})/${origin}${art}`;

const photoOf = (product: Pick<StoreProductCard, "images">) =>
  product.images.find((image) => image.startsWith(`https://${IMAGE_HOST}/`));

const nameParts = (product: StoreProductCard) => {
  const parts = product.nameMn.split(", ");
  const at = parts.findIndex((part) => part.startsWith(`${product.count} `));

  return at > 0
    ? {
        name: parts.slice(0, at).join(", "),
        count: parts[at] ?? countText(product),
        variant: parts.slice(at + 1).join(", "),
      }
    : { name: product.nameMn, count: countText(product), variant: "" };
};

export const productShareImage = (origin: string, product: StoreProductCard) => {
  const photo = photoOf(product);
  const { name, count, variant } = nameParts(product);

  const variantLayers =
    variant.length > 0
      ? [
          drawText(origin, {
            text: variant,
            width: 490,
            height: 36,
            sizes: [32, 28, 24],
            top: 440,
            left: 640,
            color: ACCENT,
          }),
        ]
      : [];

  return photo === undefined
    ? STORE_SHARE_IMAGE
    : compose(origin, "/share/product-1.jpg", [
        drawPhoto(photo, 486, 72, 62),
        drawText(origin, {
          text: product.brandName,
          width: 490,
          height: 46,
          sizes: [40, 34],
          top: 168,
          left: 640,
          color: ACCENT,
        }),
        drawText(origin, {
          text: name,
          width: 490,
          height: variant.length > 0 ? 206 : 250,
          sizes: [66, 56, 46, 40],
          top: 222,
          left: 640,
          color: INK,
        }),
        ...variantLayers,
        drawText(origin, {
          text: count,
          width: 456,
          height: 50,
          sizes: [44, 38, 32],
          centred: true,
          top: 497,
          left: 656,
          color: INK,
        }),
      ]);
};

export const shelfShareImage = (
  origin: string,
  heading: string,
  products: ReadonlyArray<StoreProductCard>,
) => {
  const photos = products.flatMap((product) => photoOf(product) ?? []).slice(0, SHELVES.length);
  const shelf = SHELVES[photos.length - 1];

  return shelf === undefined
    ? STORE_SHARE_IMAGE
    : compose(origin, shelf.art, [
        ...shelf.lefts.map((left, index) =>
          drawPhoto(photos[index] ?? "", shelf.photo, shelf.top, left),
        ),
        drawText(
          origin,
          photos.length === 1
            ? {
                text: heading,
                width: 490,
                height: 290,
                sizes: [104, 84, 66, 54],
                centred: true,
                top: 215,
                left: 640,
                color: INK,
              }
            : {
                text: heading,
                width: 760,
                height: 140,
                sizes: [104, 84, 72, 56],
                centred: true,
                top: 55,
                left: 76,
                color: INK,
              },
        ),
      ]);
};
