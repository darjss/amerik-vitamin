import type {
  DeliveryZone,
  OrderSource,
  OrderStatus,
  PaymentMethod,
  ProductForm,
  StockMoveReason,
} from "@amerik/contracts";
import { phone } from "@amerik/sdk";

export const formText: Record<ProductForm, string> = {
  softgel: "Зөөлөн капсул",
  capsule: "Капсул",
  tablet: "Шахмал",
  chewable: "Зажилдаг шахмал",
  gummy: "Гамми",
  lozenge: "Хөхдөг шахмал",
  powder: "Нунтаг",
  liquid: "Шингэн",
  drops: "Дусал",
  other: "Бусад",
};

export const reasonText: Record<StockMoveReason, string> = {
  sale: "Зарсан",
  cancel: "Цуцалсан",
  edit: "Захиалга зассан",
  receipt: "Ирсэн",
  count: "Тоолсон",
};

export const statusText: Record<OrderStatus, string> = {
  new: "Шинэ",
  paid: "Баглахад бэлэн",
  ready_to_pack: "Илгээхэд бэлэн",
  shipped: "Замд",
  delivered: "Хүргэсэн",
  cancelled: "Цуцалсан",
};

export const sourceText: Record<OrderSource, string> = {
  messenger_bot: "Messenger бот",
  messenger_human: "Messenger",
  web: "Вэб",
  brand_site: "Брэнд сайт",
  phone: "Утас",
  walk_in: "Дэлгүүр",
  notebook: "Дэвтэр",
};

export const methodText: Record<PaymentMethod, string> = {
  qpay: "QPay",
  transfer: "Шилжүүлэг",
  cash: "Бэлэн",
};

export const zoneText: Record<DeliveryZone, string> = {
  green: "Ногоон бүс",
  yellow: "Шар бүс",
  red: "Улаан бүс",
  aimag: "Орон нутаг",
};

export const phoneText = (digits: string | null) => (digits ? phone(digits) : "Утасгүй");

export const copyText = {
  idle: "Нэр, үнэ хуулах",
  copied: "Хуулсан",
  failed: "Хуулж чадсангүй",
};
