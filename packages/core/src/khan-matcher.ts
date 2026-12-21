import type { OrderId, OrderNumber, PaymentId } from "@amerik/contracts";
import * as Data from "effect/Data";

import { reducerErr, reducerOk } from "./ports.ts";
import type { ReducerResult, StoreConfig } from "./ports.ts";

export interface MatcherOrder {
  readonly id: OrderId;
  readonly number: OrderNumber;
  readonly phone: string | null;
  readonly total: number;
  readonly cancelled: boolean;
  readonly createdAtMs: number;
}

export interface MatcherPayment {
  readonly id: PaymentId;
  readonly orderId: OrderId;
  readonly amount: number;
  readonly method: "qpay" | "transfer" | "cash";
  readonly providerRef: string | null;
}

export interface KhanCredit {
  readonly sha256: string;
  readonly amount: number;
  readonly description: string;
  readonly happenedAtMs: number;
  readonly matchedOrderId: OrderId | null;
  readonly matchedPaymentId: PaymentId | null;
}

export interface MatcherState {
  readonly orders: ReadonlyMap<OrderId, MatcherOrder>;
  readonly payments: ReadonlyArray<MatcherPayment>;
  readonly credits: ReadonlyMap<string, KhanCredit>;
  /** Partial split credits accumulated per unambiguous order before balance clears. */
  readonly splitPool: ReadonlyMap<OrderId, ReadonlyArray<string>>;
}

export const emptyMatcherState = (
  orders: ReadonlyArray<MatcherOrder> = [],
  payments: ReadonlyArray<MatcherPayment> = [],
): MatcherState => {
  const orderMap = new Map<OrderId, MatcherOrder>();

  for (const order of orders) orderMap.set(order.id, order);

  return {
    orders: orderMap,
    payments: [...payments],
    credits: new Map(),
    splitPool: new Map(),
  };
};

export type MatcherCommand = Data.TaggedEnum<{
  readonly IngestSms: {
    readonly sha256: string;
    readonly amount: number;
    readonly description: string;
    readonly happenedAtMs: number;
    readonly paymentId: PaymentId;
  };
  readonly RecordManualTransfer: {
    readonly paymentId: PaymentId;
    readonly orderId: OrderId;
    readonly amount: number;
  };
  readonly AssignUnmatched: {
    readonly sha256: string;
    readonly orderId: OrderId;
    readonly paymentId: PaymentId;
  };
}>;

export const MatcherCommand = Data.taggedEnum<MatcherCommand>();

export type MatcherEvent = Data.TaggedEnum<{
  readonly CreditDuplicate: { readonly sha256: string };
  readonly CreditSkipped: {
    readonly sha256: string;
    readonly reason: "non_positive" | "fractional";
  };
  readonly CreditMatched: {
    readonly sha256: string;
    readonly orderId: OrderId;
    readonly paymentId: PaymentId;
    readonly attachedToManual: boolean;
  };
  readonly CreditSplitPooled: {
    readonly sha256: string;
    readonly orderId: OrderId;
    readonly pooledTotal: number;
    readonly remainingBalance: number;
  };
  readonly UnmatchedTransfer: {
    readonly sha256: string;
    readonly amount: number;
    readonly reason: "no_match" | "ambiguous" | "amount_mismatch";
  };
  readonly ManualTransferRecorded: {
    readonly paymentId: PaymentId;
    readonly orderId: OrderId;
    readonly amount: number;
    readonly backedByCredit: string | null;
  };
}>;

export const MatcherEvent = Data.taggedEnum<MatcherEvent>();

export type MatcherError = Data.TaggedEnum<{
  readonly CreditNotFound: { readonly sha256: string };
  readonly OrderNotFound: { readonly orderId: OrderId };
  readonly CreditAlreadyMatched: { readonly sha256: string };
}>;

export const MatcherError = Data.taggedEnum<MatcherError>();

export const matcherOrderPaid = (state: MatcherState, orderId: OrderId): number => {
  let paid = 0;

  for (const payment of state.payments) {
    if (payment.orderId === orderId) paid += payment.amount;
  }

  return paid;
};

const matcherPooledAmount = (state: MatcherState, orderId: OrderId): number => {
  const hashes = state.splitPool.get(orderId);

  if (!hashes) return 0;

  let sum = 0;

  for (const hash of hashes) {
    const credit = state.credits.get(hash);

    if (credit) sum += credit.amount;
  }

  return sum;
};

/** Checks standalone digit token so `10234` never matches inside `102345`. */
export const hasStandaloneToken = (description: string, token: string): boolean => {
  if (token.length === 0) return false;

  const escaped = token.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  const pattern = new RegExp(`(?<![0-9])${escaped}(?![0-9])`, "u");

  return pattern.test(description);
};

const findMatchingOrders = (
  state: MatcherState,
  description: string,
  happenedAtMs: number,
  config: StoreConfig,
): ReadonlyArray<MatcherOrder> => {
  const minCreated = happenedAtMs - config.smsWindowBeforeDays * 86_400_000;
  const maxCreated = happenedAtMs + config.smsWindowAfterMinutes * 60_000;
  const matches: Array<MatcherOrder> = [];

  for (const order of state.orders.values()) {
    if (order.cancelled) continue;

    if (order.createdAtMs < minCreated || order.createdAtMs > maxCreated) continue;

    const matchesOrderNumber = hasStandaloneToken(description, String(order.number));
    const matchesPhone = order.phone !== null && hasStandaloneToken(description, order.phone);

    if (matchesOrderNumber || matchesPhone) {
      matches.push(order);
    }
  }

  return matches;
};

const findUnbackedManualPayment = (
  payments: ReadonlyArray<MatcherPayment>,
  orderId: OrderId,
  amount: number,
): MatcherPayment | undefined =>
  payments.find(
    (payment) =>
      payment.orderId === orderId &&
      payment.method === "transfer" &&
      payment.providerRef === null &&
      payment.amount === amount,
  );

const findUnmatchedCreditForOrder = (
  state: MatcherState,
  order: MatcherOrder,
  amount: number,
): KhanCredit | undefined => {
  for (const credit of state.credits.values()) {
    if (credit.matchedOrderId !== null || credit.amount !== amount) continue;

    const matchesNumber = hasStandaloneToken(credit.description, String(order.number));

    const matchesPhone =
      order.phone !== null && hasStandaloneToken(credit.description, order.phone);

    if (matchesNumber || matchesPhone) return credit;
  }

  return undefined;
};

const attachCreditToManualPayment = (
  state: MatcherState,
  credit: KhanCredit,
  orderId: OrderId,
  manualPayment: MatcherPayment,
): MatcherState => {
  const payments = state.payments.map((payment) =>
    payment.id === manualPayment.id ? { ...payment, providerRef: credit.sha256 } : payment,
  );

  const credits = new Map(state.credits);
  credits.set(credit.sha256, {
    ...credit,
    matchedOrderId: orderId,
    matchedPaymentId: manualPayment.id,
  });

  return { ...state, payments, credits };
};

/** Pure synchronous Khan `7435` SMS matcher reducer (`SCARS.md` #1, Decision #10). */
export const reduceKhanMatcher = (
  state: MatcherState,
  cmd: MatcherCommand,
  config: StoreConfig,
): ReducerResult<MatcherState, MatcherEvent, MatcherError> =>
  MatcherCommand.$match(cmd, {
    IngestSms: (input) => {
      if (state.credits.has(input.sha256)) {
        return reducerOk(state, [MatcherEvent.CreditDuplicate({ sha256: input.sha256 })]);
      }

      if (input.amount <= 0) {
        return reducerOk(state, [
          MatcherEvent.CreditSkipped({ sha256: input.sha256, reason: "non_positive" }),
        ]);
      }

      if (!Number.isInteger(input.amount)) {
        return reducerOk(state, [
          MatcherEvent.CreditSkipped({ sha256: input.sha256, reason: "fractional" }),
        ]);
      }

      const credit: KhanCredit = {
        sha256: input.sha256,
        amount: input.amount,
        description: input.description,
        happenedAtMs: input.happenedAtMs,
        matchedOrderId: null,
        matchedPaymentId: null,
      };

      const candidates = findMatchingOrders(state, input.description, input.happenedAtMs, config);

      if (candidates.length === 0) {
        const credits = new Map(state.credits);
        credits.set(credit.sha256, credit);

        return reducerOk({ ...state, credits }, [
          MatcherEvent.UnmatchedTransfer({
            sha256: input.sha256,
            amount: input.amount,
            reason: "no_match",
          }),
        ]);
      }

      if (candidates.length > 1) {
        const credits = new Map(state.credits);
        credits.set(credit.sha256, credit);

        return reducerOk({ ...state, credits }, [
          MatcherEvent.UnmatchedTransfer({
            sha256: input.sha256,
            amount: input.amount,
            reason: "ambiguous",
          }),
        ]);
      }

      const order = candidates[0];

      if (!order) return reducerOk(state, []);

      // Check unbacked manual transfer first so we NEVER double-count.
      const manual = findUnbackedManualPayment(state.payments, order.id, input.amount);

      if (manual) {
        const credits = new Map(state.credits);
        credits.set(credit.sha256, credit);

        const nextState = attachCreditToManualPayment(
          { ...state, credits },
          credit,
          order.id,
          manual,
        );

        return reducerOk(nextState, [
          MatcherEvent.CreditMatched({
            sha256: input.sha256,
            orderId: order.id,
            paymentId: manual.id,
            attachedToManual: true,
          }),
        ]);
      }

      const paid = matcherOrderPaid(state, order.id);
      const remaining = order.total - paid;

      if (input.amount === remaining) {
        const payment: MatcherPayment = {
          id: input.paymentId,
          orderId: order.id,
          amount: input.amount,
          method: "transfer",
          providerRef: input.sha256,
        };

        const credits = new Map(state.credits);
        credits.set(credit.sha256, {
          ...credit,
          matchedOrderId: order.id,
          matchedPaymentId: payment.id,
        });

        return reducerOk({ ...state, payments: [...state.payments, payment], credits }, [
          MatcherEvent.CreditMatched({
            sha256: input.sha256,
            orderId: order.id,
            paymentId: payment.id,
            attachedToManual: false,
          }),
        ]);
      }

      // Split-payment pool for unambiguous single order identified by standalone order #.
      const hasOrderNumber = hasStandaloneToken(input.description, String(order.number));
      const existingPool = state.splitPool.get(order.id) ?? [];
      const pooledBefore = matcherPooledAmount(state, order.id);
      const pooledAfter = pooledBefore + input.amount;

      if (hasOrderNumber && input.amount > 0 && pooledAfter <= remaining) {
        const credits = new Map(state.credits);
        const splitPool = new Map(state.splitPool);

        if (pooledAfter === remaining) {
          const allHashes = [...existingPool, input.sha256];
          const newPayments: Array<MatcherPayment> = [];
          const events: Array<MatcherEvent> = [];

          for (const hash of allHashes) {
            const pooledCredit = hash === input.sha256 ? credit : credits.get(hash);

            if (!pooledCredit) continue;

            const pid = input.paymentId;
            credits.set(hash, {
              ...pooledCredit,
              matchedOrderId: order.id,
              matchedPaymentId: pid,
            });
            newPayments.push({
              id: pid,
              orderId: order.id,
              amount: pooledCredit.amount,
              method: "transfer",
              providerRef: hash,
            });
            events.push(
              MatcherEvent.CreditMatched({
                sha256: hash,
                orderId: order.id,
                paymentId: pid,
                attachedToManual: false,
              }),
            );
          }

          splitPool.delete(order.id);

          return reducerOk(
            { ...state, payments: [...state.payments, ...newPayments], credits, splitPool },
            events,
          );
        }

        credits.set(credit.sha256, credit);
        splitPool.set(order.id, [...existingPool, input.sha256]);

        return reducerOk({ ...state, credits, splitPool }, [
          MatcherEvent.CreditSplitPooled({
            sha256: input.sha256,
            orderId: order.id,
            pooledTotal: pooledAfter,
            remainingBalance: remaining - pooledAfter,
          }),
        ]);
      }

      const credits = new Map(state.credits);
      credits.set(credit.sha256, credit);

      return reducerOk({ ...state, credits }, [
        MatcherEvent.UnmatchedTransfer({
          sha256: input.sha256,
          amount: input.amount,
          reason: "amount_mismatch",
        }),
      ]);
    },

    RecordManualTransfer: (input) => {
      const order = state.orders.get(input.orderId);

      if (!order) return reducerErr(LedgerOrderMissing(input.orderId));

      // Symmetric reordering: if an unmatched credit with matching order/phone and amount already
      // arrived, attach it to this manual payment instead of leaving both unlinked.
      const existingCredit = findUnmatchedCreditForOrder(state, order, input.amount);

      if (existingCredit) {
        const payment: MatcherPayment = {
          id: input.paymentId,
          orderId: order.id,
          amount: input.amount,
          method: "transfer",
          providerRef: existingCredit.sha256,
        };

        const credits = new Map(state.credits);
        credits.set(existingCredit.sha256, {
          ...existingCredit,
          matchedOrderId: order.id,
          matchedPaymentId: payment.id,
        });

        return reducerOk({ ...state, payments: [...state.payments, payment], credits }, [
          MatcherEvent.ManualTransferRecorded({
            paymentId: payment.id,
            orderId: order.id,
            amount: input.amount,
            backedByCredit: existingCredit.sha256,
          }),
        ]);
      }

      // If the SMS already auto-matched and cleared this order with the same transfer amount,
      // treat the manual confirmation click as an idempotent no-op instead of double-counting.
      const alreadyMatched = state.payments.find(
        (payment) =>
          payment.orderId === order.id &&
          payment.method === "transfer" &&
          payment.providerRef !== null &&
          payment.amount === input.amount,
      );

      if (alreadyMatched && matcherOrderPaid(state, order.id) >= order.total) {
        return reducerOk(state, [
          MatcherEvent.ManualTransferRecorded({
            paymentId: alreadyMatched.id,
            orderId: order.id,
            amount: alreadyMatched.amount,
            backedByCredit: alreadyMatched.providerRef,
          }),
        ]);
      }

      const payment: MatcherPayment = {
        id: input.paymentId,
        orderId: order.id,
        amount: input.amount,
        method: "transfer",
        providerRef: null,
      };

      return reducerOk({ ...state, payments: [...state.payments, payment] }, [
        MatcherEvent.ManualTransferRecorded({
          paymentId: payment.id,
          orderId: order.id,
          amount: input.amount,
          backedByCredit: null,
        }),
      ]);
    },

    AssignUnmatched: (input) => {
      const credit = state.credits.get(input.sha256);

      if (!credit) return reducerErr(MatcherError.CreditNotFound({ sha256: input.sha256 }));

      if (credit.matchedOrderId !== null) {
        return reducerErr(MatcherError.CreditAlreadyMatched({ sha256: input.sha256 }));
      }

      const order = state.orders.get(input.orderId);

      if (!order) return reducerErr(MatcherError.OrderNotFound({ orderId: input.orderId }));

      const manual = findUnbackedManualPayment(state.payments, order.id, credit.amount);

      if (manual) {
        const nextState = attachCreditToManualPayment(state, credit, order.id, manual);

        return reducerOk(nextState, [
          MatcherEvent.CreditMatched({
            sha256: credit.sha256,
            orderId: order.id,
            paymentId: manual.id,
            attachedToManual: true,
          }),
        ]);
      }

      const payment: MatcherPayment = {
        id: input.paymentId,
        orderId: order.id,
        amount: credit.amount,
        method: "transfer",
        providerRef: credit.sha256,
      };

      const credits = new Map(state.credits);
      credits.set(credit.sha256, {
        ...credit,
        matchedOrderId: order.id,
        matchedPaymentId: payment.id,
      });

      return reducerOk({ ...state, payments: [...state.payments, payment], credits }, [
        MatcherEvent.CreditMatched({
          sha256: credit.sha256,
          orderId: order.id,
          paymentId: payment.id,
          attachedToManual: false,
        }),
      ]);
    },
  });

const LedgerOrderMissing = (orderId: OrderId) => MatcherError.OrderNotFound({ orderId });
