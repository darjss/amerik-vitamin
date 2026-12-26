import { ADDRESS_NOTE_SEPARATOR, ChatOperationId, OrderNumber, ProductId } from "@amerik/contracts";
import type { ProductDetail } from "@amerik/contracts";
import { defineTool } from "@earendil-works/pi-durable";
import type { ToolRegistration } from "@earendil-works/pi-durable";
import * as Array from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

import { Chat } from "./chat-memory";
import {
  askMom,
  findProduct,
  getChat,
  isOpen,
  listOrders,
  payUrlFor,
  saveBasket,
  say,
  sayEach,
  sendSummary,
  soldOut,
} from "./checkout";
import {
  ALREADY_PAID,
  bankDetails,
  CLAIM_ACK,
  countrysidePaysFirst,
  mnt,
  orderDue,
  orderStatusLine,
  productTitle,
  RECEIPT_ACK,
  stockLabel,
} from "./copy";
import {
  customerWroteAddress,
  customerWrotePhone,
  markCountryside,
  isPhone,
  normalizePhone,
} from "./customer-text";
import { catchUp, customerTexts, step, tellMom } from "./deliver";
import type { Cause } from "./deliver";
import { productFacts, sendProducts } from "./products";
import type { BotSettings } from "./settings";
import { Shop } from "./shop";
import type { Messenger } from "./zernio";

export type BotServices = Chat | Shop | Messenger | BotSettings;

type RunTool = <A, E>(effect: Effect.Effect<A, E, BotServices>) => Promise<A>;

type Answer = { readonly text: string; readonly ends: boolean };

const goOn = <Result>(result: Result): Answer => ({ text: JSON.stringify(result), ends: false });

const done = <Result>(result: Result): Answer => ({ text: JSON.stringify(result), ends: true });

const Items = Schema.Array(
  Schema.Struct({
    productId: ProductId,
    quantity: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 })),
  }),
).check(Schema.isMaxLength(10));

const Note = Schema.optional(Schema.String.check(Schema.isMaxLength(300)));

const Address = Schema.optional(
  Schema.String.check(Schema.isMinLength(3), Schema.isMaxLength(500)),
);

const shortage = (product: ProductDetail, quantity: number) =>
  soldOut(product)
    ? "дууссан, өөр бэлэн хувилбар санал болго"
    : product.stock !== null && product.stock < quantity
      ? `зөвхөн ${product.stock} ширхэг үлдсэн`
      : "";

const setBasket = Effect.fn("tool.setBasket")(function* setBasket({
  items,
}: {
  readonly items: typeof Items.Type;
}) {
  const { basket } = yield* getChat();

  const checked = yield* Effect.forEach(
    items,
    ({ productId, quantity }) =>
      Effect.map(
        findProduct(productId),
        Option.match({
          onNone: () => ({
            productId,
            quantity,
            name: "?",
            problem: "ийм бараа алга, дахин хай",
          }),
          onSome: (product: ProductDetail) => ({
            productId,
            quantity,
            name: productTitle(product),
            problem: shortage(product, quantity),
          }),
        }),
      ),
    { concurrency: 4 },
  );

  const accepted = checked.filter(({ problem }) => problem === "");
  const lines = accepted.map(({ productId, quantity }) => ({ productId, quantity }));

  yield* saveBasket({ ...basket, lines, quotedTotal: null });

  return goOn({
    saved: accepted,
    problems: checked.filter(({ problem }) => problem !== ""),
  });
});

const setDelivery = Effect.fn("tool.setDelivery")(function* setDelivery(input: {
  readonly phone?: string;
  readonly address?: string;
  readonly countryside?: boolean;
  readonly note?: string;
}) {
  const { basket } = yield* getChat();
  const texts = yield* customerTexts;
  const phone = input.phone === undefined ? undefined : normalizePhone(input.phone);

  const phoneProblem =
    phone === undefined
      ? undefined
      : isPhone(phone)
        ? customerWrotePhone(phone, texts)
          ? undefined
          : "харилцагч ийм утас бичээгүй"
        : "утас буруу, 8 оронтой байх ёстой";

  const addressProblem =
    input.address === undefined || customerWroteAddress(input.address, texts)
      ? undefined
      : "хаягийг харилцагчийн бичсэн үгээр нь хуул";

  const written = addressProblem === undefined ? input.address : undefined;

  const known = written ?? basket.address;

  const isCountryside = addressProblem === undefined && input.countryside === true;
  const base = known !== null && isCountryside ? markCountryside(known) : known;
  const note = input.note?.trim() ?? "";

  const address =
    base === null || note === "" || base.includes(note)
      ? base
      : `${base}${ADDRESS_NOTE_SEPARATOR}${note}`;

  const savedPhone = phoneProblem === undefined ? (phone ?? basket.phone) : basket.phone;
  yield* saveBasket({ ...basket, phone: savedPhone, address, quotedTotal: null });

  return goOn({
    phone: savedPhone,
    address,
    problems: [phoneProblem, addressProblem].flatMap((problem) => problem ?? []),
  });
});

const NOT_IN_CHAT = "энэ чатад ийм захиалга алга";

const findOrder = Effect.fn("tool.findOrder")(function* findOrder(number: OrderNumber | undefined) {
  const orders = yield* listOrders();

  return Option.fromNullishOr(
    orders.find((order) => number === undefined || order.number === number),
  );
});

const changeAddress = Effect.fn("tool.changeAddress")(function* changeAddress(
  order: Effect.Success<ReturnType<typeof listOrders>>[number],
  address: string,
  cause: Cause,
) {
  const shop = yield* Shop;
  const { chatId } = yield* (yield* Chat).thread;
  const isWritten = customerWroteAddress(address, yield* customerTexts);

  const refuseCountrysideCod = Effect.gen(function* payFirst() {
    yield* tellMom(
      step(cause, "mom").operationId,
      `№${order.number} орон нутгийн хаяг руу солих хүсэлт, төлбөрөө эхэлж төлнө:\n${address}`,
    );

    yield* sayEach(
      countrysidePaysFirst(order, yield* shop.storeConfig(), yield* payUrlFor(order.id)),
      cause,
    );

    return done("орон нутаг төлбөрөө эхэлж төлнө гэдгийг хэлж, төлөх линк явуулсан");
  });

  return yield* isWritten
    ? shop.changeChatOrderAddress({ chatId, orderId: order.id, address }).pipe(
        Effect.as(goOn({ applied: true, order: order.number, address })),
        Effect.catchTags({
          OrderNotFound: () => Effect.succeed(goOn({ applied: false, reason: NOT_IN_CHAT })),
          WrongOrderStatus: () =>
            Effect.succeed(goOn({ applied: false, reason: orderStatusLine(order) })),
          InvalidOrder: () => refuseCountrysideCod,
        }),
      )
    : Effect.succeed(goOn({ applied: false, reason: "хаягийг харилцагчийн үгээр нь хуул" }));
});

const cancel = Effect.fn("tool.cancel")(function* cancel(
  order: Effect.Success<ReturnType<typeof listOrders>>[number],
) {
  const shop = yield* Shop;
  const { chatId } = yield* (yield* Chat).thread;

  return yield* shop.cancelChatOrder({ chatId, orderId: order.id }).pipe(
    Effect.as(goOn({ applied: true, order: order.number, status: "цуцалсан" })),
    Effect.catchTags({
      OrderNotFound: () => Effect.succeed(goOn({ applied: false, reason: NOT_IN_CHAT })),
      WrongOrderStatus: () =>
        Effect.succeed(goOn({ applied: false, reason: orderStatusLine(order) })),
    }),
  );
});

const orderStatus = Effect.fn("tool.orderStatus")(function* orderStatus({
  orderNumber,
}: {
  readonly orderNumber?: OrderNumber;
}) {
  const orders = yield* listOrders();

  const found = orders.filter(({ number }) => orderNumber === undefined || number === orderNumber);

  return goOn(
    found.length === 0
      ? { orders: [], note: NOT_IN_CHAT }
      : {
          orders: found.slice(0, 3).map((order) => ({
            number: order.number,
            status: order.status,
            meaning: orderStatusLine(order),
            total: mnt(order.total),
            unpaid: mnt(order.balance),
            address: order.address,
            items: order.lines.map((line) => `${productTitle(line)} ×${line.quantity}`),
          })),
        },
  );
});

const PAID_ORDER_IS_RECENT = { days: 7 };

const paymentHelp = Effect.fn("tool.paymentHelp")(function* paymentHelp(
  {
    kind,
    hasReceiptPhoto,
  }: { readonly kind: "claim" | "details"; readonly hasReceiptPhoto?: boolean },
  cause: Cause,
) {
  const shop = yield* Shop;
  const { basket, deliveryFee } = yield* getChat();
  const config = yield* shop.storeConfig();
  const orders = (yield* listOrders()).filter(({ status }) => status !== "cancelled");
  const unpaid = orders.find(({ balance }) => balance > 0);
  const recent = DateTime.subtract(yield* DateTime.now, PAID_ORDER_IS_RECENT);

  const isAboutPaidOrder =
    unpaid === undefined &&
    basket.lines.length === 0 &&
    orders.some(({ createdAt }) => createdAt >= DateTime.toDateUtc(recent));

  const texts = yield* Match.value({ kind, isAboutPaidOrder }).pipe(
    Match.when({ isAboutPaidOrder: true }, () => Effect.succeed([ALREADY_PAID])),
    Match.when({ kind: "claim" }, () =>
      Effect.succeed([hasReceiptPhoto === true ? RECEIPT_ACK : CLAIM_ACK]),
    ),
    Match.orElse(() =>
      unpaid === undefined
        ? Effect.succeed(bankDetails(config, basket.phone, deliveryFee))
        : Effect.map(payUrlFor(unpaid.id), (payUrl) => orderDue(unpaid, config, payUrl)),
    ),
  );

  yield* tellMom(
    step(cause, "mom").operationId,
    unpaid === undefined
      ? `Шилжүүлсэн гэж бичсэн, энэ чатад ${orders.length === 0 ? "захиалга" : "шинэ захиалга"} бүртгэлгүй`
      : `Шилжүүлсэн гэж бичсэн, №${unpaid.number}, төлөгдөөгүй ${mnt(unpaid.balance)}`,
  ).pipe(Effect.when(Effect.succeed(kind === "claim" && !isAboutPaidOrder)));

  yield* sayEach(texts, cause);

  return done(texts.join("\n"));
});

const tellMomWanted = Effect.fn("tool.tellMomWanted")(function* tellMomWanted(product: string) {
  const { chatId } = yield* (yield* Chat).thread;
  const name = product.toLowerCase().replaceAll(/[^\p{L}\p{N}]+/gu, "-");

  yield* tellMom(
    ChatOperationId.make(`${chatId}:wanted:${name}`),
    `Авах гэсэн боловч каталогид алга эсвэл дууссан: ${product}`,
  );
});

const reply = Effect.fn("tool.reply")(function* reply(
  input: {
    readonly text: string;
    readonly missingProducts?: ReadonlyArray<string>;
    readonly productIds?: ReadonlyArray<ProductId>;
    readonly allPhotos?: boolean;
  },
  cause: Cause,
) {
  yield* Effect.forEach(input.missingProducts ?? [], tellMomWanted, { discard: true });

  const outcome = yield* say(input.text, step(cause, "text"));

  const products = yield* sendProducts(
    input.productIds ?? [],
    step(cause, "products"),
    input.allPhotos,
  );

  return done(
    outcome === "mom_has_chat"
      ? "дэлгүүрийн эзэн өөрөө бичиж байгаа тул явуулаагүй"
      : { sent: true, products: products.map(productTitle) },
  );
});

const confirm = Effect.fn("tool.confirm")(function* confirm(cause: Cause) {
  const asked = (yield* catchUp).find(({ id }) => id === cause.answersId);

  const { basket } = yield* getChat();
  const wanted = new Set(basket.lines.map(({ productId }) => productId));

  const sold = (yield* listOrders()).find(
    (order) =>
      order.source === "messenger_human" &&
      isOpen(order) &&
      order.lines.some(({ productId }) => wanted.has(productId)) &&
      asked !== undefined &&
      order.createdAt > asked.writtenAt,
  );

  return yield* sold === undefined
    ? Effect.map(sendSummary(cause), done)
    : Effect.succeed(
        goOn({
          sent: false,
          reason: `Дэлгүүрийн эзэн үүнийг өөрөө тохирсон, №${sold.number} гэж бүртгэгдсэн. Дахин захиалга үүсгэхгүй, reply-аар товч хариул. Өөр бараа нэмж авах бол ask_mom дууд.`,
        }),
      );
});

export const shopTools = (run: RunTool): ReadonlyArray<ToolRegistration> => {
  const tool = <Input extends object, E>(
    name: string,
    description: string,
    input: Schema.Decoder<Input>,
    execute: (args: Input, cause: Cause) => Effect.Effect<Answer, E, BotServices>,
  ) =>
    defineTool({
      name,
      description,
      parameters: Schema.toJsonSchemaDocument(input).schema,
      replay: "safe",
      execute: (args, api) =>
        run(
          Effect.gen(function* runTool() {
            const { memory, thread } = yield* Chat;
            const { chatId } = yield* thread;

            const cause = {
              operationId: ChatOperationId.make(
                `${chatId}:${name}:${memory.get("life")}:${api.taskId}`,
              ),
              answersId: memory.get("run")?.answersId ?? null,
            };

            const answer = yield* Result.match(
              Schema.decodeUnknownResult(Schema.toCodecJson(input))(args),
              {
                onSuccess: (decoded) => execute(decoded, cause),
                onFailure: (error) => Effect.succeed(goOn({ error: error.message.slice(0, 500) })),
              },
            );

            return {
              output: [{ type: "text" as const, text: answer.text }],
              control: answer.ends ? { terminate: true } : undefined,
            };
          }),
        ),
    });

  return [
    tool(
      "find_products",
      "Дэлгүүрийн каталогиос бараа хайх (1-3 англи үг, олон бараанд 4 хүртэл зэрэг дуудаж болно).",
      Schema.Struct({
        query: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
      }),
      ({ query }) =>
        Effect.gen(function* search() {
          const found = yield* (yield* Shop).searchStoreProducts({ query });

          return goOn(
            Array.sortWith(found, soldOut, Order.Boolean)
              .slice(0, 8)
              .map((product) => ({
                id: product.id,
                name: productTitle({ name: product.name, brand: product.brandName }),
                nameMn: product.nameMn,
                potency: product.potency,
                count: product.count,
                price: product.price,
                stock: stockLabel(product.stock),
              })),
          );
        }),
    ),
    tool(
      "product_details",
      "Барааны бүрэн мэдээлэл: уух тун (dose), шошгын заавар, тайлбар, найрлага, анхааруулга (id-аар, хамгийн ихдээ 5).",
      Schema.Struct({
        ids: Schema.Array(ProductId).check(Schema.isMinLength(1), Schema.isMaxLength(5)),
      }),
      ({ ids }) =>
        Effect.map(Effect.forEach(ids, findProduct, { concurrency: 4 }), (found) =>
          goOn(Array.getSomes(found).map(productFacts)),
        ),
    ),
    tool(
      "set_basket",
      "Сагсны бараануудыг нэг дор тохируулах (бүрэн шинэчилнэ). items=[] бол сагсыг хоосолно.",
      Schema.Struct({ items: Items }),
      setBasket,
    ),
    tool(
      "set_delivery",
      "Харилцагчийн бичсэн утас/хаяг/тэмдэглэлийг хадгалах. Улаанбаатараас гадна бол countryside: true.",
      Schema.Struct({
        phone: Schema.optional(Schema.String.check(Schema.isMaxLength(30))),
        address: Address,
        countryside: Schema.optional(Schema.Boolean),
        note: Note,
      }),
      setDelivery,
    ),
    tool(
      "confirm_order",
      "Захиалгын хураангуй, баталгаажуулах товчийг илгээх. Дуудсаны дараа reply хэрэггүй.",
      Schema.Record(Schema.String, Schema.Json),
      (_input, cause) => confirm(cause),
    ),
    tool(
      "change_order",
      "Өгсөн захиалгын хаяг засах (address) эсвэл цуцлах (cancel). applied: false бол ask_mom дууд.",
      Schema.Struct({
        action: Schema.Literals(["address", "cancel"]),
        address: Address,
        orderNumber: Schema.optional(OrderNumber),
      }),
      ({ action, address, orderNumber }, cause) =>
        Effect.flatMap(
          findOrder(orderNumber),
          Option.match({
            onNone: () => Effect.succeed(goOn({ applied: false, reason: NOT_IN_CHAT })),
            onSome: (order) =>
              Match.value({ action, status: order.status }).pipe(
                Match.when({ action: "cancel", status: "cancelled" }, () =>
                  Effect.succeed(goOn({ applied: true, status: "цуцалсан" })),
                ),
                Match.when(
                  () => !isOpen(order),
                  () => Effect.succeed(goOn({ applied: false, reason: orderStatusLine(order) })),
                ),
                Match.when({ action: "cancel" }, () => cancel(order)),
                Match.orElse(() => changeAddress(order, address ?? "", cause)),
              ),
          }),
        ),
    ),
    tool(
      "order_status",
      "Энэ чатын захиалгын явц, хүргэлт ба төлбөрийн төлөв шалгах.",
      Schema.Struct({ orderNumber: Schema.optional(OrderNumber) }),
      orderStatus,
    ),
    tool(
      "payment_help",
      'Төлбөр төлсөн тухай мэдэгдэл ("claim", баримтын зураг эсвэл "шилжүүлсэн") эсвэл данс, дүн илгээх ("details"). Баримтын зураг ирсэн бол hasReceiptPhoto: true. Дуудсаны дараа reply хэрэггүй.',
      Schema.Struct({
        kind: Schema.Literals(["claim", "details"]),
        hasReceiptPhoto: Schema.optional(Schema.Boolean),
      }),
      paymentHelp,
    ),
    tool(
      "ask_mom",
      "Дэлгүүрийн эзэнд дамжуулах. Бараа ирээгүй, гэмтэлтэй/буруу ирсэн, change_order амжилтгүй болсон, гомдол, гааль/хууль, хүнтэй ярих хүсэлт. Товч тайлбарыг note-д бич (харилцагчид илгээгдэхгүй). Дуудсаны дараа reply хэрэггүй.",
      Schema.Struct({
        reason: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
        note: Note,
      }),
      ({ reason, note }, cause) =>
        Effect.map(askMom({ reason, note: note ?? "" }, cause), ({ text }) => done(text)),
    ),
    tool(
      "reply",
      "Харилцагч руу бичих цорын ганц арга. missingProducts: харилцагчийн авахыг хүссэн, каталогид алга эсвэл дууссан тодорхой бараанууд, тус бүрийг нь тусад нь (find_products-ийн name, олдоогүй бол харилцагчийн хэлсэн нэр).",
      Schema.Struct({
        text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(300)),
        missingProducts: Schema.optional(
          Schema.Array(Schema.String.check(Schema.isMinLength(2), Schema.isMaxLength(120))).check(
            Schema.isMaxLength(5),
          ),
        ),
        productIds: Schema.optional(Schema.Array(ProductId).check(Schema.isMaxLength(6))),
        allPhotos: Schema.optional(Schema.Boolean),
      }),
      reply,
    ),
  ];
};
