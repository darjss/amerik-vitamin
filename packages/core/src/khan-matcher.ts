import type { OrderNumber, PaymentId } from "@amerik/contracts";
import * as Match from "effect/Match";

import type { StoreConfig } from "./ports.ts";

interface MatchableOrder {
  readonly number: OrderNumber;
  readonly phone: string | null;
  readonly cancelled: boolean;
  readonly createdAtMs: number;
}

const hasStandaloneToken = (description: string, token: string) =>
  token.length > 0 && description.split(/[^0-9]+/u).includes(token);

export const khanCandidates = <Order extends MatchableOrder>(
  orders: Iterable<Order>,
  credit: { readonly description: string; readonly happenedAtMs: number },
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
