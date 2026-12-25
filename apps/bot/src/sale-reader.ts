import { OrderNumber } from "@amerik/contracts";
import type { ChatOrder, ChatView, ProductRow } from "@amerik/contracts";
import type { ImageContent, TextContent } from "@earendil-works/pi-ai";
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import type { BotEnv } from "../infra/worker";
import type { StoredMessage } from "./deliver";
import { connectModel } from "./model";
import { readPhotos } from "./photos";
import { photosOf, plainText } from "./transcript";

const READING_TIMEOUT_MS = 40_000;

const MESSAGES_WITH_PHOTOS = 8;

const Count = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 }));

const Amount = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

const ReadSale = Schema.Struct({
  agreedMsg: Schema.Int,
  orderNumber: Schema.NullOr(OrderNumber),
  cancelled: Schema.Boolean,
  items: Schema.Array(
    Schema.Struct({
      label: Schema.String,
      product: Schema.NullOr(Schema.Int),
      guessed: Schema.Boolean,
      quantity: Schema.NullOr(Count),
      unitPrice: Schema.NullOr(Amount),
    }),
  ),
  total: Schema.NullOr(Amount),
  deliveryFee: Schema.NullOr(Amount),
  phone: Schema.NullOr(Schema.String),
  address: Schema.NullOr(Schema.String),
  pickup: Schema.Boolean,
});

export type ReadSale = typeof ReadSale.Type;

const Reading = Schema.Struct({ sales: Schema.Array(ReadSale) });

class ReadingFailed extends Data.TaggedError("ReadingFailed")<{ readonly cause: unknown }> {}

type Product = typeof ProductRow.Type;

const catalogRow = ({ name, nameMn, price, stock }: Product, index: number) =>
  `${index} | ${name} | ${nameMn} | ${price}${stock !== null && stock <= 0 ? " | out" : ""}`;

const instructions = (
  catalog: ReadonlyArray<Product>,
) => `You read a Facebook Messenger chat from "Amerik huns baraa", a Mongolian shop that sells imported vitamins and supplements. MOM messages are the shop's owner typing by hand. CUSTOMER messages are the buyer. BOT messages are the shop's bot. Messages are numbered #0, #1, ... and photos follow the message they belong to. "[empty]" is a message whose content was not captured, often a thumbs-up or a photo.

Report every sale MOM closed herself. A sale is closed when both hold:
1. The customer clearly decided to buy specific products ("avii", "avna", "zahialya", picked a numbered option, or paid for them).
2. MOM agreed to the sale after that decision: said za/ok/болсон about taking it, scheduled delivery or pick-up, quoted a full total, sent bank details, or acknowledged a payment. When MOM asked for the address and phone beforehand ("hayag utsaa uldeegeerei") and the customer then provided both, that also counts.

Not sales: questions, price checks, stock checks, and customers who only asked, reacted or went quiet after a price. When MOM's only reply to the decision was asking for the address or phone and the customer never answered with either, it is not a sale yet. A sale the BOT made with its own "Зөв бол За гэж бичээрэй" summary is not MOM's sale, unless MOM then changed what is sold or its price. Swapping or returning a product from an earlier order is not a new sale. Report an empty list when there is none.

A chat can hold more than one sale, for example a repeat order days later, or two orders to different addresses. Changes before MOM's final quote are one sale with the final contents. "Saved orders" above the messages are already recorded. When a sale is one of them, put its number in orderNumber, also when MOM changed or cancelled it later in the chat. A new purchase after a saved order is a new sale with orderNumber null.

Fields:
- agreedMsg: the number of MOM's last message that settled what is sold or its price. It must be a MOM message. When she only asked for the address and phone, use that message.
- items: one entry per product.
  - product: the row number in the catalog below, or null when no row matches. Products often appear only in photos (price-tagged grids, circled bottles, the customer's own bottle) or in brief Mongolian or English text. Match by brand, name, strength, pack size and MOM's price. Chat prices can differ from catalog prices by a few thousand. Rows marked "out" can be sold too.
  - guessed: false when the chat or photo settles which row it is. When several rows fit equally well (only "magnesium glycinate 110k"), give the most likely row and set guessed to true. false when product is null.
  - label: the product as written or shown.
  - quantity: how many. One bottle is 1 when the customer takes "this one". null when the chat leaves it open.
  - unitPrice: what MOM charged for one, in ₮. null when she never said a price for it, or when her later total implies a different price for one.
- total: MOM's final total for the whole order in ₮, never a deposit or a remaining balance. She writes thousands, so "120+5=125" is total 125000 and deliveryFee 5000. Other forms: "13*70=910+5", a bare "240k" for the whole order, or the customer's own sum that MOM confirms. null when no total was said. A price for one product alone is a unitPrice, not a total.
- deliveryFee: the delivery fee in ₮, 0 when MOM said delivery is free or included, null when it was not mentioned.
- phone: the delivery phone, digits only, the first one if the customer gave two.
- address: the delivery address on one line, copied in the customer's own words. null when pickup is true.
- pickup: true when the customer comes to take it.
- cancelled: true only when the customer or MOM called the sale off after it was agreed ("болилоо", "цуцаллаа", bought elsewhere). A delay is not a cancellation.

"Saved details" are what this customer gave before. Use them only when the customer clearly places a repeat order without writing the phone or address again. Use null for anything the chat does not settle. Never invent a value.

Catalog (row | name | Mongolian name | price ₮):
${catalog.map(catalogRow).join("\n")}`;

const ubTime = (at: Date) =>
  DateTime.formatIso(DateTime.add(DateTime.fromDateUnsafe(at), { hours: 8 }))
    .slice(5, 16)
    .replace("T", " ");

const orderRow = (order: typeof ChatOrder.Type) =>
  [
    `№${order.number}`,
    ubTime(order.createdAt),
    order.status,
    order.lines.map(({ name, quantity }) => `${name} ×${quantity}`).join(", "),
    `total ${order.total}`,
    `phone ${order.customerPhone ?? "none"}`,
  ].join(" · ");

export type SaleContext = {
  readonly page: ReadonlyArray<StoredMessage>;
  readonly catalog: ReadonlyArray<Product>;
  readonly orders: ReadonlyArray<typeof ChatOrder.Type>;
  readonly basket: (typeof ChatView.Type)["basket"];
};

const SPEAKERS = { customer: "CUSTOMER", mom: "MOM", bot: "BOT" } as const;

const chatContent = Effect.fn("sales.chatContent")(function* chatContent({
  page,
  orders,
  basket,
}: SaleContext) {
  const withPhotos = page.filter((message) => photosOf(message).length > 0);
  const shown = new Set(withPhotos.slice(-MESSAGES_WITH_PHOTOS).map(({ id }) => id));

  const messages = yield* Effect.forEach(
    page,
    (message, index) =>
      readPhotos(shown.has(message.id) ? photosOf(message) : []).pipe(
        Effect.map((photos): ReadonlyArray<TextContent | ImageContent> => {
          const text = plainText(message) || "[empty]";
          const speaker = SPEAKERS[message.sender];

          return [
            { type: "text", text: `#${index} ${ubTime(message.writtenAt)} ${speaker}: ${text}` },
            ...photos,
          ];
        }),
      ),
    { concurrency: 2 },
  );

  const known = [
    `Saved details: phone ${basket.phone ?? "none"}, address ${basket.address ?? "none"}`,
    `Saved orders: ${orders.length === 0 ? "none" : ""}`,
    ...orders.map(orderRow),
  ].join("\n");

  return [{ type: "text" as const, text: known }, ...messages.flat()];
});

const makeSaleReader = (env: BotEnv) => {
  const { model, models } = connectModel(env);

  const read = Effect.fn("sales.read")(function* read(context: SaleContext) {
    const content = yield* chatContent(context);
    const timestamp = DateTime.toEpochMillis(yield* DateTime.now);

    const answer = yield* Effect.tryPromise({
      try: (signal) =>
        models.complete(
          model,
          {
            systemPrompt: instructions(context.catalog),
            messages: [{ role: "user", content, timestamp }],
            tools: [
              {
                name: "report_sales",
                description: "Report the sales MOM closed in this chat.",
                parameters: Schema.toJsonSchemaDocument(Reading).schema,
              },
            ],
          },
          { signal, reasoningEffort: "low", timeoutMs: READING_TIMEOUT_MS, maxRetries: 0 },
        ),
      catch: (cause) => new ReadingFailed({ cause }),
    });

    const call = yield* Effect.fromNullishOr(
      answer.content.find((part) => part.type === "toolCall"),
    ).pipe(Effect.mapError(() => new ReadingFailed({ cause: answer.errorMessage })));

    const { sales } = yield* Schema.decodeUnknownEffect(Schema.toCodecJson(Reading))(
      call.arguments,
    ).pipe(Effect.mapError((cause) => new ReadingFailed({ cause })));

    return sales;
  });

  return { read };
};

export class SaleReader extends Context.Service<SaleReader, ReturnType<typeof makeSaleReader>>()(
  "amerik/bot/SaleReader",
) {}

export const saleReaderLayer = (env: BotEnv) => Layer.succeed(SaleReader, makeSaleReader(env));
