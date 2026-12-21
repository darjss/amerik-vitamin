import type { OrderId, OrderNumber, PaymentId } from "@amerik/contracts";
import * as Match from "effect/Match";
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
  readonly proposedPaymentId: PaymentId;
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

export const matcherOrderPaid = (state: MatcherState, orderId: OrderId) =>
  state.payments.reduce((sum, p) => sum + (p.orderId === orderId ? p.amount : 0), 0);

export const hasStandaloneToken = (description: string, token: string) =>
  token.length > 0 && description.split(/[^0-9]+/u).includes(token);

export const khanCandidates = <
  Order extends Pick<MatcherOrder, "number" | "phone" | "createdAtMs" | "cancelled">,
>(
  orders: Iterable<Order>,
  credit: Pick<KhanCredit, "description" | "happenedAtMs">,
  config: StoreConfig,
) =>
  Array.from(orders).filter(
    (order) =>
      !order.cancelled &&
      order.createdAtMs >= credit.happenedAtMs - config.smsWindowBeforeDays * 86_400_000 &&
      order.createdAtMs <= credit.happenedAtMs + config.smsWindowAfterMinutes * 60_000 &&
      (hasStandaloneToken(credit.description, String(order.number)) ||
        (order.phone?.length === 8 && hasStandaloneToken(credit.description, order.phone))),
  );

export const decideKhanMatch = (
  amount: number,
  remaining: number,
  manual: ReadonlyArray<PaymentId>,
) =>
  Match.value(manual).pipe(
    Match.when(
      ([first, ...rest]) => first !== undefined && rest.length === 0,
      ([paymentId]) =>
        ({ kind: "attach", paymentId }) satisfies { kind: "attach"; paymentId: PaymentId },
    ),
    Match.when(
      (rows) => rows.length === 0 && amount === remaining,
      () => ({ kind: "record" }) satisfies { kind: "record" },
    ),
    Match.orElse(() => ({ kind: "unmatched" }) satisfies { kind: "unmatched" }),
  );

const manualPayments = (state: MatcherState, orderId: OrderId, amount: number) =>
  state.payments.filter(
    (p) =>
      p.orderId === orderId &&
      p.amount === amount &&
      p.method === "transfer" &&
      p.providerRef === null,
  );

const applyCredits = (
  state: MatcherState,
  order: MatcherOrder,
  items: ReadonlyArray<KhanCredit>,
  manual?: PaymentId,
) => {
  const payments = [...state.payments];
  const credits = new Map(state.credits);
  const remainingPool = new Map(state.splitPool);
  const used = new Set(items.map((item) => item.sha256));
  const pending = (remainingPool.get(order.id) ?? []).filter((hash) => !used.has(hash));
  remainingPool.delete(order.id);
  const splitPool = pending.length === 0 ? remainingPool : remainingPool.set(order.id, pending);

  const events = items.map((credit) => {
    const paymentId = manual ?? credit.proposedPaymentId;
    credits.set(credit.sha256, {
      ...credit,
      matchedOrderId: order.id,
      matchedPaymentId: paymentId,
    });

    const payment: MatcherPayment = {
      id: paymentId,
      orderId: order.id,
      amount: credit.amount,
      method: "transfer",
      providerRef: credit.sha256,
    };

    const index = payments.findIndex((row) => row.id === paymentId);
    payments.splice(index < 0 ? payments.length : index, index < 0 ? 0 : 1, payment);

    return MatcherEvent.CreditMatched({
      sha256: credit.sha256,
      orderId: order.id,
      paymentId,
      attachedToManual: manual !== undefined,
    });
  });

  return reducerOk({ ...state, payments, credits, splitPool }, events);
};

const ingest = (
  state: MatcherState,
  input: Extract<MatcherCommand, { _tag: "IngestSms" }>,
  config: StoreConfig,
) => {
  const { sha256, amount, description, happenedAtMs, paymentId } = input;

  const credit: KhanCredit = {
    sha256,
    amount,
    description,
    happenedAtMs,
    proposedPaymentId: paymentId,
    matchedOrderId: null,
    matchedPaymentId: null,
  };

  const saved = { ...state, credits: new Map(state.credits).set(sha256, credit) };

  const unmatched = (reason: "no_match" | "ambiguous" | "amount_mismatch") =>
    reducerOk(saved, [MatcherEvent.UnmatchedTransfer({ sha256, amount, reason })]);

  const candidates = khanCandidates(state.orders.values(), credit, config);

  return Match.value(candidates).pipe(
    Match.when(
      (rows) => rows.length === 0,
      () => unmatched("no_match"),
    ),
    Match.when(
      (rows) => rows.length > 1,
      () => unmatched("ambiguous"),
    ),
    Match.orElse(([order]) => {
      const remaining = order.total - matcherOrderPaid(state, order.id);
      const manual = manualPayments(state, order.id, amount);

      const decision = decideKhanMatch(
        amount,
        remaining,
        manual.map((p) => p.id),
      );

      return Match.value(decision).pipe(
        Match.when({ kind: "attach" }, ({ paymentId: existing }) =>
          applyCredits(state, order, [credit], existing),
        ),
        Match.when({ kind: "record" }, () => applyCredits(state, order, [credit])),
        Match.when({ kind: "unmatched" }, () => {
          const hashes = [...(state.splitPool.get(order.id) ?? []), sha256];
          const items = hashes.flatMap((hash) => saved.credits.get(hash) ?? []);
          const pooledTotal = items.reduce((sum, item) => sum + item.amount, 0);

          return Match.value(pooledTotal).pipe(
            Match.when(
              (total) =>
                manual.length > 0 ||
                !hasStandaloneToken(description, String(order.number)) ||
                total > remaining,
              () => unmatched("amount_mismatch"),
            ),
            Match.when(remaining, () => applyCredits(state, order, items)),
            Match.orElse(() =>
              reducerOk({ ...saved, splitPool: new Map(state.splitPool).set(order.id, hashes) }, [
                MatcherEvent.CreditSplitPooled({
                  sha256,
                  orderId: order.id,
                  pooledTotal,
                  remainingBalance: remaining - pooledTotal,
                }),
              ]),
            ),
          );
        }),
        Match.exhaustive,
      );
    }),
  );
};

export const reduceKhanMatcher = (
  state: MatcherState,
  cmd: MatcherCommand,
  config: StoreConfig,
): ReducerResult<MatcherState, MatcherEvent, MatcherError> =>
  MatcherCommand.$match(cmd, {
    IngestSms: (input) =>
      Match.value(input).pipe(
        Match.when(
          ({ sha256 }) => state.credits.has(sha256),
          ({ sha256 }) => reducerOk(state, [MatcherEvent.CreditDuplicate({ sha256 })]),
        ),
        Match.when(
          ({ amount }) => amount <= 0 || !Number.isInteger(amount),
          ({ sha256, amount }) =>
            reducerOk(state, [
              MatcherEvent.CreditSkipped({
                sha256,
                reason: amount <= 0 ? "non_positive" : "fractional",
              }),
            ]),
        ),
        Match.orElse(() => ingest(state, input, config)),
      ),
    RecordManualTransfer: ({ orderId, paymentId, amount }) =>
      Match.value(state.orders.get(orderId)).pipe(
        Match.when(undefined, () => reducerErr(MatcherError.OrderNotFound({ orderId }))),
        Match.orElse((order) => {
          const candidates = Array.from(state.credits.values()).filter((credit) => {
            const matches = khanCandidates(state.orders.values(), credit, config);

            return (
              credit.matchedOrderId === null &&
              credit.amount === amount &&
              matches.length === 1 &&
              matches[0]?.id === orderId
            );
          });

          const credit = candidates.length === 1 ? candidates[0] : undefined;

          const prior = state.payments.find(
            (p) =>
              p.orderId === orderId &&
              p.method === "transfer" &&
              p.amount === amount &&
              p.providerRef !== null,
          );

          const duplicate =
            credit === undefined &&
            prior !== undefined &&
            matcherOrderPaid(state, orderId) >= order.total;

          const payment: MatcherPayment = {
            id: paymentId,
            orderId,
            amount,
            method: "transfer",
            providerRef: null,
          };

          const next = { ...state, payments: [...state.payments, payment] };

          const recorded =
            credit === undefined ? next : applyCredits(next, order, [credit], paymentId).state;

          return reducerOk(duplicate ? state : recorded, [
            MatcherEvent.ManualTransferRecorded({
              paymentId: duplicate ? prior.id : paymentId,
              orderId,
              amount,
              backedByCredit: duplicate ? prior.providerRef : (credit?.sha256 ?? null),
            }),
          ]);
        }),
      ),
    AssignUnmatched: ({ sha256, orderId, paymentId }) =>
      Match.value(state.credits.get(sha256)).pipe(
        Match.when(undefined, () => reducerErr(MatcherError.CreditNotFound({ sha256 }))),
        Match.when(
          (credit) => credit.matchedOrderId !== null,
          () => reducerErr(MatcherError.CreditAlreadyMatched({ sha256 })),
        ),
        Match.orElse((credit) => {
          const order = state.orders.get(orderId);

          return order === undefined
            ? reducerErr(MatcherError.OrderNotFound({ orderId }))
            : applyCredits(
                state,
                order,
                [{ ...credit, proposedPaymentId: paymentId }],
                manualPayments(state, orderId, credit.amount)[0]?.id,
              );
        }),
      ),
  });
