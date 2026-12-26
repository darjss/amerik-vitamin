import type { OrderNumber, PaymentId } from "@amerik/contracts";
import * as Match from "effect/Match";

import type { StoreConfig } from "./ports.ts";

interface MatchableOrder {
  readonly number: OrderNumber;
  readonly phone: string | null;
  readonly createdAt: Date;
}

const hasStandaloneToken = (description: string, token: string) =>
  token.length > 0 && description.split(/[^0-9]+/u).includes(token);

export const khanCandidates = <Order extends MatchableOrder>(
  orders: Iterable<Order>,
  credit: { readonly description: string; readonly happenedAt: Date },
  config: StoreConfig,
) => {
  const happenedAt = credit.happenedAt.getTime();

  const recent = Array.from(orders).filter(
    ({ createdAt }) =>
      createdAt.getTime() >= happenedAt - config.smsWindowBeforeDays * 86_400_000 &&
      createdAt.getTime() <= happenedAt + config.smsWindowAfterMinutes * 60_000,
  );

  const byNumber = recent.filter((order) =>
    hasStandaloneToken(credit.description, String(order.number)),
  );

  return byNumber.length > 0
    ? byNumber
    : recent.filter(
        (order) => order.phone?.length === 8 && hasStandaloneToken(credit.description, order.phone),
      );
};

export const decideKhanMatch = (
  amount: number,
  remaining: number,
  manual: ReadonlyArray<PaymentId>,
) =>
  Match.value(manual).pipe(
    Match.when(
      ([first]) => first !== undefined,
      ([paymentId]) =>
        ({ kind: "attach", paymentId }) satisfies { kind: "attach"; paymentId: PaymentId },
    ),
    Match.when(
      () => amount === remaining,
      () => ({ kind: "record" }) satisfies { kind: "record" },
    ),
    Match.orElse(() => ({ kind: "unmatched" }) satisfies { kind: "unmatched" }),
  );
