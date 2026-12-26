import { stockLevel } from "@amerik/contracts";
import type { ChatOrder, OrderStatus, StockLevel, StoreConfigView } from "@amerik/contracts";
import * as Match from "effect/Match";

type Order = typeof ChatOrder.Type;

const DELIVERY_UB = "өнөөдөр эсвэл маргааш 12-с хойш хүргэнэ";

const DISPATCH_COUNTRYSIDE = "төлбөр орсны дараа унаанд тавьж явуулна";

export const CART_EMPTY = "Ямар бараа авах вэ?";

export const CART_CHANGED = "Сагс өөрчлөгдсөн байна.";

export const NEEDS_DELIVERY = "За хаяг утсаа үлдээгээрэй";

export const NEEDS_PHONE = "Утасны дугаараа үлдээгээрэй";

export const NEEDS_ADDRESS = "Хаягаа үлдээгээрэй";

export const NEEDS_APT = "Байр, тоотоо нэмээд бичээрэй";

export const ADDRESS_UNSERVED =
  "Энэ хаяг Улаанбаатарын хүргэлтийн бүсээс гадна байна (7 буудал / Толгойт / Ботаник / Яармаг хилээс гадна). Хүргэлтийн бүс доторх хаяг бичих эсвэл орон нутгийн унаанд тавиулах бол хэлээрэй.";

export const EDIT_PROMPT = "Юу өөрчлөх вэ?";

export const ASK_PRODUCT = "Ямар витамин сонирхож байна вэ?";

export const CLAIM_ACK = "За шалгаад хэлье";

export const RECEIPT_ACK = "Баярлалаа, баримт хүлээж авлаа.";

export const ALREADY_PAID = "Төлбөр орсон байна";

export const HANDOFF = "Шалгаад хэлье";

export const STOREPAY_LINK =
  "StorePay-ээр авах бол +11% нэмэгдээд https://zary.mn/stores/54723 линкээр авч болно.";

export const IMAGE_UNREADABLE = "Зураг харагдахгүй байна, дахин явуулна уу.";

export const CONFIRM_PROMPT = 'Зөв бол "За" гэж бичээрэй';

export const SOLD_OUT = "Дууссан";

export const mnt = (amount: number) => `${Math.round(amount).toLocaleString("en-US")}₮`;

const STOCK_LABELS = {
  unknown: "Бэлэн байгаа",
  ok: "Бэлэн байгаа",
  low: "Цөөн үлдсэн",
  out: SOLD_OUT,
} satisfies Record<StockLevel, string>;

export const stockLabel = (stock: number | null) => STOCK_LABELS[stockLevel(stock)];

export const pickupInfo = (landmark: string) =>
  `Болно оо, ирээд авч болно. Хаяг: ${landmark}. Хэдэн цагт ирэхээ бичээрэй.`;

export const deliveryInfo = (chatFee: number) =>
  `УБ хүргэлт ${mnt(chatFee)}, өнөөдөр эсвэл маргааш 12-с хойш хүргэнэ (бараагаа аваад шилжүүлнэ). Орон нутаг руу төлбөр орсны дараа унаанд тавина.`;

const TITLE_LIMIT = 44;

const shortened = (title: string) => {
  const cut = title.slice(0, TITLE_LIMIT - 1);
  const space = cut.lastIndexOf(" ");

  return `${(space > 24 ? cut.slice(0, space) : cut).replace(/[,\s-]+$/u, "")}…`;
};

export const productTitle = ({
  name,
  brand,
}: {
  readonly name: string;
  readonly brand: string;
}) => {
  const clean = name.trim().replaceAll(/\s+/gu, " ");

  const title = clean.toLowerCase().startsWith(brand.toLowerCase())
    ? clean
    : `${brand} ${clean}`.trim();

  return title.length <= TITLE_LIMIT ? title : shortened(title);
};

export const followUpText = (
  products: ReadonlyArray<Parameters<typeof productTitle>[0]>,
  { phone, address }: { readonly phone: string | null; readonly address: string | null },
) => {
  const goods = products.length === 0 ? "Асуусан бараагаа" : products.map(productTitle).join(", ");

  const needed = Match.value({
    hasGoods: products.length > 0,
    hasPhone: phone !== null,
    hasAddress: address !== null,
  }).pipe(
    Match.when({ hasPhone: false, hasAddress: false }, () => "хаяг, утсаа үлдээгээрэй"),
    Match.when({ hasPhone: false }, () => "утсаа үлдээгээрэй"),
    Match.when({ hasAddress: false }, () => "хаягаа үлдээгээрэй"),
    Match.when({ hasGoods: true }, () => "байр, тоотоо нэмээд бичээрэй"),
    Match.orElse(() => "нэрийг нь бичээрэй"),
  );

  return `${goods} авах бол ${needed}, хүргээд өгье 😊`;
};

export const pickedProduct = (
  product: Parameters<typeof productTitle>[0] & { readonly price: number },
) => `${productTitle(product)}, ${mnt(product.price)}. `;

type PricedLine = {
  readonly name: string;
  readonly brand: string;
  readonly quantity: number;
  readonly unitPrice: number;
};

const inThousands = (amount: number) => amount % 1000 === 0;

const priceEquation = (total: number, lines: ReadonlyArray<PricedLine>) => {
  const bottles = lines.flatMap((line) =>
    Array.from({ length: line.quantity }, () => line.unitPrice),
  );

  const delivery = total - bottles.reduce((sum, price) => sum + price, 0);
  const parts = delivery > 0 ? [...bottles, delivery] : bottles;

  return parts.length > 1 && parts.length <= 6 && delivery >= 0 && parts.every(inThousands)
    ? `${parts.map((part) => part / 1000).join("+")}=${total / 1000}к`
    : mnt(total);
};

const itemsInline = (lines: ReadonlyArray<PricedLine>) =>
  lines
    .map((line) =>
      line.quantity > 1 ? `${productTitle(line)} ×${line.quantity}` : productTitle(line),
    )
    .join(", ");

export const confirmSummary = (basket: {
  readonly lines: ReadonlyArray<PricedLine>;
  readonly deliveryFee: number;
  readonly total: number;
  readonly phone: string;
  readonly address: string;
}) =>
  [
    ...basket.lines.map(
      (line) => `${productTitle(line)} × ${line.quantity} — ${mnt(line.unitPrice * line.quantity)}`,
    ),
    `Хүргэлт: ${mnt(basket.deliveryFee)} · Нийт: ${mnt(basket.total)}`,
    `Утас: ${basket.phone} · Хаяг: ${basket.address}`,
  ].join("\n");

export type Bank = Pick<StoreConfigView, "khanAccount" | "khanAccountName">;

const transferMessages = (
  { khanAccount, khanAccountName }: Bank,
  { ask, reference }: { readonly ask: string; readonly reference: string | null },
) => {
  const owner = khanAccountName === null ? "" : ` (${khanAccountName})`;

  return [
    `${ask} доорх Хаан банкны данс руу${owner} шилжүүлээд баримтаа явуулаарай.\nУтга: ${reference ?? "утасны дугаар"}`,
    khanAccount,
  ];
};

const orderPrice = (order: Order) =>
  `${itemsInline(order.lines)} · ${priceEquation(order.total, order.lines)}`;

const paymentLinkLine = (payUrl: string | undefined) =>
  payUrl === undefined ? [] : [`Энэ линкээр бас төлж болно: ${payUrl}`];

export const orderCreated = (order: Order, bank: Bank, payUrl: string | undefined) =>
  order.terms === "cod"
    ? [
        `За баярлалаа, захиалга авлаа 😊 ${orderPrice(order)}, ${DELIVERY_UB}.`,
        ...transferMessages(bank, {
          ask: "Бараагаа хүлээж аваад",
          reference: order.customerPhone,
        }),
      ]
    : [
        `За авлаа. ${orderPrice(order)}, ${DISPATCH_COUNTRYSIDE}.`,
        ...transferMessages(bank, { ask: "Төлбөрөө", reference: order.customerPhone }),
        ...paymentLinkLine(payUrl),
      ];

const amountDue = (order: Order) =>
  order.balance < order.total
    ? `${itemsInline(order.lines)} · үлдэгдэл ${mnt(order.balance)}`
    : orderPrice(order);

export const orderDue = (order: Order, bank: Bank, payUrl: string | undefined) => [
  order.status === "delivered" ? `Бараа очлоо. ${amountDue(order)}` : amountDue(order),
  ...transferMessages(bank, { ask: "Төлбөрөө", reference: order.customerPhone }),
  ...paymentLinkLine(payUrl),
];

export const countrysidePaysFirst = (order: Order, bank: Bank, payUrl: string | undefined) => [
  `Орон нутаг руу ${DISPATCH_COUNTRYSIDE}.`,
  ...orderDue(order, bank, payUrl),
];

export const bankDetails = (bank: Bank, phone: string | null, chatFee: number) =>
  transferMessages(bank, {
    ask: `Барааны үнэ + хүргэлт ${mnt(chatFee)}-г`,
    reference: phone,
  });

const STATUS_LABELS = {
  new: "Өнөөдөр эсвэл маргааш 12-с хойш хүргэнэ",
  paid: ALREADY_PAID,
  ready_to_pack: "Өнөөдөр эсвэл маргааш 12-с хойш хүргэнэ",
  shipped: "Өнөөдөр хүргэлтэд гарсан",
  delivered: "Хүргэгдсэн байна",
  cancelled: "Цуцлагдсан",
} satisfies Record<OrderStatus, string>;

export const orderStatusLine = (order: Pick<Order, "number" | "status">) =>
  `№${order.number} · ${STATUS_LABELS[order.status]}`;
