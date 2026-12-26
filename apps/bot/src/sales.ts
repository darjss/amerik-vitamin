import { ChatOperationId, mentionsPhone } from "@amerik/contracts";
import type { AgreedSale, ChatOrder, OrderNumber, ProductId, ProductRow } from "@amerik/contracts";
import * as Array from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import * as Result from "effect/Result";

import { Chat } from "./chat-memory";
import type { SalesReading } from "./chat-memory";
import { getChat, isOpen, listOrders } from "./checkout";
import { mnt } from "./copy";
import {
  customerWroteAddress,
  customerWrotePhone,
  isCountrysideAddress,
  isPhone,
  normalizePhone,
} from "./customer-text";
import { catchUp, tellMom } from "./deliver";
import type { StoredMessage } from "./deliver";
import { SaleReader } from "./sale-reader";
import type { ReadSale, SaleContext } from "./sale-reader";
import { Shop } from "./shop";

const MINUTE_MS = 60_000;

const DAY_MS = 24 * 60 * MINUTE_MS;

const SALE_STAYS_FRESH_MS = 3 * DAY_MS;

const FIRST_LOOK_MS = 5 * MINUTE_MS;

const MAX_PRICE_DRIFT = 0.2;

type Fees = { readonly chat: number; readonly website: number };

type SaleLine = {
  readonly productId: ProductId;
  readonly quantity: number;
  readonly shopPrice: number;
  readonly saidPrice: number | null;
};

type Order = typeof ChatOrder.Type;

const sumOf = (lines: ReadonlyArray<SaleLine>, price: (line: SaleLine) => number) =>
  lines.reduce((sum, line) => sum + price(line) * line.quantity, 0);

const splitTotal = (lines: ReadonlyArray<SaleLine>, goods: number, deliveryFee: number) => {
  const shopGoods = sumOf(lines, ({ shopPrice }) => shopPrice);

  const priced = lines.map(({ productId, quantity, shopPrice }) => ({
    productId,
    quantity,
    unitPrice: Math.floor((shopPrice * goods) / shopGoods),
  }));

  const leftover =
    goods - priced.reduce((sum, { unitPrice, quantity }) => sum + unitPrice * quantity, 0);

  return { lines: priced, deliveryFee: deliveryFee + leftover };
};

const priceSale = (
  sale: Pick<ReadSale, "total" | "deliveryFee" | "pickup">,
  lines: ReadonlyArray<SaleLine>,
  fees: Fees,
) => {
  const goods = sumOf(lines, ({ saidPrice, shopPrice }) => saidPrice ?? shopPrice);
  const usualFee = sale.pickup ? 0 : fees.chat;
  const possibleFees = sale.pickup ? [0] : [fees.chat, fees.website, 0];

  const deliveryFee =
    sale.deliveryFee ?? possibleFees.find((fee) => goods + fee === sale.total) ?? usualFee;

  const total = sale.total ?? goods + deliveryFee;
  const shopTotal = sumOf(lines, ({ shopPrice }) => shopPrice) + usualFee;

  return Match.value({
    isFarOff: Math.abs(total - shopTotal) > shopTotal * MAX_PRICE_DRIFT,
    isExact: total === goods + deliveryFee,
    hasSaidPrice: lines.some(({ saidPrice }) => saidPrice !== null),
  }).pipe(
    Match.when({ isFarOff: true }, () =>
      Result.fail(`нийт ${mnt(total)}, дэлгүүрийн үнээр ${mnt(shopTotal)}, хол зөрсөн`),
    ),
    Match.when({ isExact: true }, () =>
      Result.succeed({
        total,
        deliveryFee,
        lines: lines.map(({ productId, quantity, shopPrice, saidPrice }) => ({
          productId,
          quantity,
          unitPrice: saidPrice ?? shopPrice,
        })),
      }),
    ),
    Match.when({ hasSaidPrice: true }, () =>
      Result.fail(`нийт ${mnt(total)}, бараа хүргэлтээ нэмбэл ${mnt(goods + deliveryFee)}`),
    ),
    Match.orElse(() =>
      Result.succeed({ total, ...splitTotal(lines, total - deliveryFee, deliveryFee) }),
    ),
  );
};

const findLines = (
  items: ReadSale["items"],
  catalog: ReadonlyArray<typeof ProductRow.Type>,
): Array.NonEmptyReadonlyArray<Result.Result<SaleLine, string>> =>
  Array.match(items, {
    onEmpty: () => [Result.fail("бараа")],
    onNonEmpty: Array.map(({ product, guessed, quantity, unitPrice, label }) => {
      const found = product === null || guessed ? undefined : catalog[product];

      return found === undefined
        ? Result.fail(`аль бараа вэ («${label}»)`)
        : quantity === null
          ? Result.fail(`хэдэн ширхэг («${label}»)`)
          : Result.succeed({
              productId: found.id,
              quantity,
              shopPrice: found.price,
              saidPrice: unitPrice,
            });
    }),
  });

const checkSale = (
  sale: ReadSale,
  { page, catalog, basket }: SaleContext,
  { agreedAt, fees }: { readonly agreedAt: Date; readonly fees: Fees },
): Result.Result<{ readonly total: number; readonly sale: AgreedSale }, ReadonlyArray<string>> => {
  const texts = page.map(({ text }) => text ?? "");
  const phone = normalizePhone(sale.phone ?? "");
  const address = sale.pickup ? null : (sale.address?.trim() ?? "");
  const [lines, unknown] = Array.separate(findLines(sale.items, catalog));

  const isPhoneKnown =
    isPhone(phone) && (phone === basket.phone || customerWrotePhone(phone, texts));

  const isAddressKnown =
    address === null ||
    (address.length >= 6 && (address === basket.address || customerWroteAddress(address, texts)));

  const priced = unknown.length > 0 ? undefined : priceSale(sale, lines, fees);

  const problems = [
    ...unknown,
    ...(isPhoneKnown ? [] : ["утас"]),
    ...(isAddressKnown ? [] : ["хаяг"]),
    ...(priced !== undefined && Result.isFailure(priced) ? [priced.failure] : []),
  ];

  return problems.length === 0 &&
    priced !== undefined &&
    Result.isSuccess(priced) &&
    Array.isReadonlyArrayNonEmpty(priced.success.lines)
    ? Result.succeed({
        total: priced.success.total,
        sale: {
          agreedAt,
          phone,
          address,
          lines: priced.success.lines,
          deliveryFee: priced.success.deliveryFee,
        },
      })
    : Result.fail(problems);
};

const saidInChat = ({ items, total, phone, address, pickup }: ReadSale) =>
  [
    ...items.map(({ label, quantity }) => `${label} ×${quantity ?? "?"}`),
    ...(total === null ? [] : [`Нийт ${mnt(total)}`]),
    ...(phone === null ? [] : [`Утас ${phone}`]),
    ...(pickup ? ["Ирж авна"] : address === null ? [] : [`Хаяг ${address}`]),
  ].join("\n");

const contentKey = ({ items, total, address }: ReadSale) =>
  [
    ...items.map(({ product, quantity }) => `${product}x${quantity}`),
    total,
    address?.replaceAll(/\D+/gu, "-"),
  ].join(",");

const tellUnclear = Effect.fn("sales.tellUnclear")(function* tellUnclear(
  operationId: ChatOperationId,
  sale: ReadSale,
  problems: ReadonlyArray<string>,
) {
  yield* tellMom(
    ChatOperationId.make(`${operationId}:unclear:${problems.join(",")}`),
    `таны чатаар тохирсон борлуулалтыг бүртгэж чадсангүй.\nТодорхойгүй: ${problems.join(", ")}\n\nЧатаас уншсан:\n${saidInChat(sale)}\n\nДутууг нь чатдаа бичвэл өөрөө дахин уншиж бүртгэнэ.`,
  );
});

const tellDiffers = Effect.fn("sales.tellDiffers")(function* tellDiffers(
  number: OrderNumber,
  sale: ReadSale,
) {
  const { chatId } = yield* (yield* Chat).thread;

  yield* tellMom(
    ChatOperationId.make(`${chatId}:sale-differs:${number}:${contentKey(sale)}`),
    `чатад №${number} захиалгаас өөр эсвэл дахин тохирсон байна. Давхардуулахгүйн тулд шинээр бүртгээгүй.\n\nЧатаас уншсан:\n${saidInChat(sale)}\n\nӨөрчлөлт бол №${number}-г самбараас засаарай, тусдаа захиалга бол самбараас нэмээрэй.`,
  );
});

const tellCancelled = Effect.fn("sales.tellCancelled")(function* tellCancelled(
  number: OrderNumber,
) {
  const { chatId } = yield* (yield* Chat).thread;

  yield* tellMom(
    ChatOperationId.make(`${chatId}:sale-cancelled:${number}`),
    `чатад №${number} захиалгыг болих гэж ярьсан байна. Захиалга хэвээр байгаа, болих бол самбараас цуцлаарай.`,
  );
});

const isSameAsOrder = (sale: ReadSale, order: Order, { catalog }: SaleContext) => {
  const goods = order.lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
  const quantities = new Map(order.lines.map((line) => [line.productId, line.quantity]));

  const hasSameLines =
    sale.items.length === order.lines.length &&
    sale.items.every(({ product, quantity }) => {
      const found = product === null ? undefined : catalog[product];

      return found !== undefined && quantities.get(found.id) === quantity;
    });

  return hasSameLines && [null, goods, order.total].includes(sale.total);
};

const isMoved = ({ address }: ReadSale, order: Order, { page }: SaleContext) =>
  address !== null &&
  !customerWroteAddress(address, [order.address ?? ""]) &&
  page.some(({ writtenAt }) => writtenAt > order.createdAt);

const compareWithOrder = (sale: ReadSale, order: Order, context: SaleContext, agreedAt: Date) =>
  sale.cancelled
    ? tellCancelled(order.number).pipe(Effect.when(Effect.succeed(isOpen(order))))
    : tellDiffers(order.number, sale).pipe(
        Effect.when(
          Effect.succeed(
            isMoved(sale, order, context) ||
              (agreedAt > order.createdAt && !isSameAsOrder(sale, order, context)),
          ),
        ),
      );

const placeSale = Effect.fn("sales.placeSale")(function* placeSale(
  operationId: ChatOperationId,
  read: ReadSale,
  { total, sale }: { readonly total: number; readonly sale: AgreedSale },
  savedNow: Set<OrderNumber>,
) {
  const shop = yield* Shop;
  const { chatId } = yield* (yield* Chat).thread;

  return yield* shop
    .placeChatOrder({
      chatId,
      operationId,
      closedBy: "mom",
      agreedTotal: total,
      terms: isCountrysideAddress(sale.address ?? "") ? "prepay" : "cod",
      fulfillment: sale.address === null ? "pickup" : "courier",
      sale,
    })
    .pipe(
      Effect.tap((placed) => Effect.sync(() => savedNow.add(placed.number))),
      Effect.tap((placed) =>
        tellDiffers(placed.number, read).pipe(Effect.when(Effect.succeed(placed.total !== total))),
      ),
      Effect.as(false),
      Effect.catchTags({
        ChatNotFound: Effect.die,
        MomNotInChat: Effect.die,
        ChatSaleRecorded: ({ number, placedAt }) =>
          tellDiffers(number, read).pipe(
            Effect.when(Effect.succeed(sale.agreedAt > placedAt || savedNow.has(number))),
            Effect.as(false),
          ),
        ChatOrderChanged: () => tellUnclear(operationId, read, ["бараа"]).pipe(Effect.as(true)),
        ChatBasketIncomplete: () => tellUnclear(operationId, read, ["хаяг"]).pipe(Effect.as(true)),
        InvalidOrder: () => tellUnclear(operationId, read, ["бараа"]).pipe(Effect.as(true)),
      }),
    );
});

const readAndRecord = Effect.fn("sales.readAndRecord")(function* readAndRecord(
  page: ReadonlyArray<StoredMessage>,
) {
  const { memory, thread } = yield* Chat;
  const { chatId } = yield* thread;
  const shop = yield* Shop;
  const { basket, deliveryFee } = yield* getChat();
  const orders = yield* listOrders();
  const catalog = (yield* shop.listProducts()).filter(({ archivedAt }) => archivedAt === null);
  const website = (yield* shop.storeConfig()).deliveryFee;
  const context = { page, orders, basket, catalog };
  const sales = yield* (yield* SaleReader).read(context);
  const oldest = DateTime.toEpochMillis(yield* DateTime.now) - SALE_STAYS_FRESH_MS;
  const savedNow = new Set<OrderNumber>();

  const record = (sale: ReadSale, index: number) => {
    const agreed = page[sale.agreedMsg];
    const twins = sales.slice(0, index).filter(({ agreedMsg }) => agreedMsg === sale.agreedMsg);

    const recordAgreed = ({ id, writtenAt }: StoredMessage) => {
      const operationId = ChatOperationId.make(`${chatId}:sale:${id}:${twins.length}`);

      const order = orders.find(
        ({ number, status, createdAt }) =>
          number === sale.orderNumber && (status !== "cancelled" || createdAt >= writtenAt),
      );

      const placeOrAsk = Result.match(
        checkSale(sale, context, {
          agreedAt: writtenAt,
          fees: { chat: deliveryFee, website },
        }),
        {
          onFailure: (problems) => tellUnclear(operationId, sale, problems).pipe(Effect.as(true)),
          onSuccess: (checked) => placeSale(operationId, sale, checked, savedNow),
        },
      );

      return order === undefined
        ? sale.cancelled
          ? Effect.succeed(false)
          : placeOrAsk
        : compareWithOrder(sale, order, context, writtenAt).pipe(Effect.as(false));
    };

    return agreed?.sender === "mom" && agreed.writtenAt.getTime() >= oldest
      ? recordAgreed(agreed)
      : Effect.succeed(false);
  };

  const unclear = yield* Effect.forEach(sales, record);

  memory.put("sales", {
    messageIds: page.map(({ id }) => id),
    isUnclear: unclear.some(Boolean),
  });
});

const hasNewSaleTalk = (
  page: ReadonlyArray<StoredMessage>,
  read: SalesReading | undefined,
  now: DateTime.Utc,
) => {
  const mom = page.findLast(({ sender }) => sender === "mom");
  const shop = page.findLast(({ sender }) => sender !== "customer");
  const seen = new Set(read?.messageIds);
  const isMomsTurn = shop?.sender === "mom" || read?.isUnclear === true;

  return (
    mom !== undefined &&
    DateTime.toEpochMillis(now) - mom.writtenAt.getTime() <= SALE_STAYS_FRESH_MS &&
    page.some(
      ({ id, sender, text }) =>
        !seen.has(id) &&
        (sender === "mom" || (sender === "customer" && (isMomsTurn || mentionsPhone(text ?? "")))),
    )
  );
};

export const recordSales = Effect.fn("sales.recordSales")(function* recordSales(
  page: ReadonlyArray<StoredMessage>,
) {
  const { memory } = yield* Chat;
  const now = yield* DateTime.now;

  yield* hasNewSaleTalk(page, memory.get("sales"), now) ? readAndRecord(page) : Effect.void;
});

const nextLook = (page: ReadonlyArray<StoredMessage>, now: number) => {
  const quietFor = now - (page.at(-1)?.writtenAt.getTime() ?? 0);
  const wait = Math.max(FIRST_LOOK_MS, Math.min(quietFor, DAY_MS - quietFor));

  return quietFor < DAY_MS ? { rescheduleAt: now + wait } : undefined;
};

const lookAtChat = Effect.fn("sales.lookAtChat")(function* lookAtChat(now: number) {
  const { chatId } = yield* (yield* Chat).thread;
  const page = yield* catchUp;
  const { next } = yield* getChat();
  const later = nextLook(page, now);

  const tellUnread = tellMom(
    ChatOperationId.make(`${chatId}:sales-unread:${page.at(-1)?.id}`),
    "бот энэ чатыг уншиж чадсангүй. Энд борлуулалт хаасан бол самбарт орсон эсэхийг шалгаарай.",
  );

  return yield* Match.valueTags(next, {
    WakeAt: ({ at }) => Effect.succeed({ rescheduleAt: at.getTime() }),
    Answer: () =>
      recordSales(page).pipe(
        Effect.as(true),
        Effect.tapError((error) => Effect.logWarning("Sales not read", chatId, error)),
        Effect.orElseSucceed(() => false),
        Effect.flatMap((isRead) => (isRead || later !== undefined ? Effect.void : tellUnread)),
        Effect.as(later),
      ),
  });
});

export const lookForSales = Effect.gen(function* lookForSales() {
  const now = DateTime.toEpochMillis(yield* DateTime.now);

  return yield* lookAtChat(now).pipe(
    Effect.tapCause((cause) => Effect.logWarning("Look for sales failed", cause)),
    Effect.catchCause(() => Effect.succeed({ rescheduleAt: now + FIRST_LOOK_MS })),
  );
});
