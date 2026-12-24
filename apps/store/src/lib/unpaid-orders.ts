import type { ProductId, ResolvedPaymentLink } from "@amerik/contracts";

import type { CheckoutForm } from "./checkout-form";
import { formattedAddress } from "./checkout-form";
import type { JsonValue } from "./device-store";
import { readDevice, readFiniteNumber, readString, toEntryMap, writeDevice } from "./device-store";

const UNPAID_KEY = "amerik.unpaid.v1";

const DELIVERY_KEY = "amerik.delivery.v1";

const MAX_UNPAID = 3;

export type OrderedLine = {
  readonly productId: ProductId;
  readonly quantity: number;
};

type UnpaidOrder = {
  readonly code: string;
  readonly form: CheckoutForm;
  readonly lines: ReadonlyArray<OrderedLine>;
};

export const isOrderPaid = (order: ResolvedPaymentLink["order"]) =>
  order.status !== "cancelled" && (order.status !== "new" || order.balance <= 0);

const decodeForm = (value: JsonValue | undefined): CheckoutForm | undefined => {
  const map = toEntryMap(value);
  const text = (key: string) => (map ? readString(map, key) : undefined) ?? "";

  return map
    ? {
        phone: text("phone"),
        name: text("name"),
        fulfillment: text("fulfillment") === "pickup" ? "pickup" : "courier",
        region: text("region") === "aimag" ? "aimag" : "ub",
        district: text("district"),
        address: text("address"),
        aimag: text("aimag"),
        aimagNote: text("aimagNote"),
        notes: text("notes"),
        method: text("method") === "qpay" ? "qpay" : "transfer",
      }
    : undefined;
};

const decodeLines = (value: JsonValue | undefined): ReadonlyArray<OrderedLine> =>
  Array.isArray(value)
    ? value.flatMap((entry) => {
        const map = toEntryMap(entry);
        const productId = map ? readString(map, "productId") : undefined;
        const quantity = map ? readFiniteNumber(map, "quantity") : undefined;

        return productId !== undefined && quantity !== undefined
          ? [{ productId: productId as ProductId, quantity }]
          : [];
      })
    : [];

export const readUnpaidOrders = (): ReadonlyArray<UnpaidOrder> => {
  const stored = readDevice(UNPAID_KEY);

  return Array.isArray(stored)
    ? stored.flatMap((entry) => {
        const map = toEntryMap(entry);
        const code = map ? readString(map, "code") : undefined;
        const form = decodeForm(map?.get("form"));

        return code !== undefined && form !== undefined
          ? [{ code, form, lines: decodeLines(map?.get("lines")) }]
          : [];
      })
    : [];
};

const writeUnpaidOrders = (unpaid: ReadonlyArray<UnpaidOrder>) =>
  writeDevice(UNPAID_KEY, JSON.stringify(unpaid.slice(0, MAX_UNPAID)));

export const rememberUnpaidOrder = (order: UnpaidOrder) =>
  writeUnpaidOrders([order, ...readUnpaidOrders().filter(({ code }) => code !== order.code)]);

export const forgetUnpaidOrder = (code: string) =>
  writeUnpaidOrders(readUnpaidOrders().filter((order) => order.code !== code));

export const takeOrderedLines = (code: string): ReadonlyArray<OrderedLine> => {
  const paid = readUnpaidOrders().find((order) => order.code === code);
  const _forgotten = paid ? writeUnpaidOrders([]) : undefined;

  return paid?.lines ?? [];
};

const orderFingerprint = (form: CheckoutForm, lines: ReadonlyArray<OrderedLine>) =>
  JSON.stringify([
    form.phone,
    form.name.trim(),
    form.fulfillment,
    formattedAddress(form),
    form.notes.trim(),
    lines.map((line) => `${line.productId}:${line.quantity}`).toSorted(),
  ]);

export const findSameUnpaidOrder = (form: CheckoutForm, lines: ReadonlyArray<OrderedLine>) =>
  readUnpaidOrders().find(
    (order) => orderFingerprint(order.form, order.lines) === orderFingerprint(form, lines),
  );

export const rememberDelivery = (form: CheckoutForm) =>
  writeDevice(DELIVERY_KEY, JSON.stringify({ ...form, name: "", notes: "" }));

export const forgetDelivery = () => writeDevice(DELIVERY_KEY, "null");

export const readRememberedForm = () =>
  readUnpaidOrders()[0]?.form ?? decodeForm(readDevice(DELIVERY_KEY));
