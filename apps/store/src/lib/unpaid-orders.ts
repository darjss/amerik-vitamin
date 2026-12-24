import type { ProductId } from "@amerik/contracts";

import { resolvePaymentLinkAction } from "../frames/store-actions";
import type { CheckoutForm } from "./checkout-form";
import { formattedAddress } from "./checkout-form";
import type { JsonValue } from "./device-store";
import {
  readDevice,
  readFiniteNumber,
  readString,
  toEntryMap,
  UNPAID_KEY,
  writeDevice,
} from "./device-store";
import { isOrderPaid } from "./store-format";

const DELIVERY_KEY = "amerik.delivery.v1";

const MAX_UNPAID = 3;

export type OrderedLine = {
  readonly productId: ProductId;
  readonly quantity: number;
};

type UnpaidOrder = {
  readonly code: string;
  readonly due: number | undefined;
  readonly fingerprint: string;
  readonly lines: ReadonlyArray<OrderedLine>;
  readonly photos: ReadonlyArray<string>;
};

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
        method: text("method") === "transfer" ? "transfer" : "qpay",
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

const decodePhotos = (value: JsonValue | undefined): ReadonlyArray<string> =>
  Array.isArray(value)
    ? value.flatMap((entry) =>
        entry !== null && entry.constructor === String ? [entry as string] : [],
      )
    : [];

const readUnpaidOrders = (): ReadonlyArray<UnpaidOrder> => {
  const stored = readDevice(UNPAID_KEY);

  return Array.isArray(stored)
    ? stored.flatMap((entry) => {
        const map = toEntryMap(entry);
        const code = map ? readString(map, "code") : undefined;
        const fingerprint = map ? readString(map, "fingerprint") : undefined;

        return code !== undefined && fingerprint !== undefined
          ? [
              {
                code,
                due: map ? readFiniteNumber(map, "due") : undefined,
                fingerprint,
                lines: decodeLines(map?.get("lines")),
                photos: decodePhotos(map?.get("photos")),
              },
            ]
          : [];
      })
    : [];
};

export const newestUnpaidOrder = () => readUnpaidOrders()[0];

export const followNewestUnpaidOrder = (
  follow: (order: ReturnType<typeof newestUnpaidOrder>) => void,
) => {
  const onStorage = (event: StorageEvent) =>
    event.key === UNPAID_KEY ? follow(newestUnpaidOrder()) : undefined;

  window.addEventListener("storage", onStorage);

  return () => window.removeEventListener("storage", onStorage);
};

const writeUnpaidOrders = (unpaid: ReadonlyArray<UnpaidOrder>) => {
  const newest = readUnpaidOrders()[0]?.code;
  const newestDone = newest !== undefined && unpaid.every(({ code }) => code !== newest);
  const remembered = newestDone ? readRememberedForm() : undefined;
  writeDevice(UNPAID_KEY, JSON.stringify(unpaid.slice(0, MAX_UNPAID)));
  window.dispatchEvent(new StorageEvent("storage", { key: UNPAID_KEY }));

  const _trimmed = remembered
    ? rememberDelivery({ ...remembered, name: "", notes: "" })
    : undefined;
};

export const rememberUnpaidOrder = (order: UnpaidOrder) =>
  writeUnpaidOrders([order, ...readUnpaidOrders().filter(({ code }) => code !== order.code)]);

const forgetUnpaidOrder = (code: string) =>
  writeUnpaidOrders(readUnpaidOrders().filter((order) => order.code !== code));

const rememberDue = (code: string, due: number) =>
  writeUnpaidOrders(
    readUnpaidOrders().map((order) => (order.code === code ? { ...order, due } : order)),
  );

const withoutLines = (
  lines: ReadonlyArray<OrderedLine>,
  taken: ReadonlyArray<OrderedLine>,
): ReadonlyArray<OrderedLine> =>
  lines.map(({ productId, quantity }) => ({
    productId,
    quantity: Math.max(
      0,
      quantity - (taken.find((line) => line.productId === productId)?.quantity ?? 0),
    ),
  }));

export const takeOrderedLines = (code: string): ReadonlyArray<OrderedLine> => {
  const unpaid = readUnpaidOrders();
  const taken = unpaid.find((order) => order.code === code)?.lines ?? [];

  const _forgotten =
    taken.length > 0
      ? writeUnpaidOrders(
          unpaid
            .filter((order) => order.code !== code)
            .map((order) => ({ ...order, lines: withoutLines(order.lines, taken) })),
        )
      : undefined;

  return taken;
};

const settleUnpaidOrder = async (
  code: string,
  onPaid: (lines: ReadonlyArray<OrderedLine>) => void,
) => {
  const link = await resolvePaymentLinkAction(code);
  const paid = link.ok && isOrderPaid(link.data.order);
  const dead = link.ok ? link.expired || link.data.order.status === "cancelled" : link.notFound;

  const _settled = paid
    ? onPaid(takeOrderedLines(code))
    : dead
      ? forgetUnpaidOrder(code)
      : link.ok
        ? rememberDue(code, link.data.order.balance)
        : undefined;
};

export const settleUnpaidOrders = (onPaid: (lines: ReadonlyArray<OrderedLine>) => void) =>
  Promise.allSettled(
    readUnpaidOrders()
      .filter(({ code }) => window.location.pathname !== `/pay/${code}`)
      .map(({ code }) => settleUnpaidOrder(code, onPaid)),
  );

const NO_FINGERPRINT = "";

export const orderFingerprint = async (form: CheckoutForm, lines: ReadonlyArray<OrderedLine>) => {
  const details = JSON.stringify([
    form.phone,
    form.name.trim(),
    form.fulfillment,
    formattedAddress(form),
    form.notes.trim(),
    lines.map((line) => `${line.productId}:${line.quantity}`).toSorted(),
  ]);

  try {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(details));

    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(
      "",
    );
  } catch {
    return NO_FINGERPRINT;
  }
};

export const findSameUnpaidOrder = (fingerprint: string) =>
  readUnpaidOrders().find(
    (order) => fingerprint !== NO_FINGERPRINT && order.fingerprint === fingerprint,
  );

const ORDER_KEY = "amerik.order-key.v1";

let orderKey: string | undefined;

const readOrderKey = () => {
  const map = toEntryMap(readDevice(ORDER_KEY));

  return map ? readString(map, "orderKey") : undefined;
};

export const currentOrderKey = () => {
  orderKey ??= readOrderKey() ?? crypto.randomUUID();
  writeDevice(ORDER_KEY, JSON.stringify({ orderKey }));

  return orderKey;
};

export const forgetOrderKey = () => {
  orderKey = undefined;
  writeDevice(ORDER_KEY, "null");
};

export const rememberDelivery = (form: CheckoutForm) =>
  writeDevice(DELIVERY_KEY, JSON.stringify(form));

export const forgetDelivery = () => writeDevice(DELIVERY_KEY, "null");

export const readRememberedForm = () => decodeForm(readDevice(DELIVERY_KEY));
