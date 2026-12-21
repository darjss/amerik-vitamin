import { OrderId, OrderNumber, PaymentId } from "@amerik/contracts";
import { describe, expect, it } from "vite-plus/test";
import * as Predicate from "effect/Predicate";
import * as fc from "fast-check";

import {
  emptyMatcherState,
  hasStandaloneToken,
  MatcherCommand,
  matcherOrderPaid,
  reduceKhanMatcher,
} from "./khan-matcher.ts";
import type { MatcherOrder } from "./khan-matcher.ts";
import type { StoreConfig } from "./ports.ts";

const TEST_CONFIG: StoreConfig = {
  deliveryFee: 3500,
  cutoffHourUb: 13,
  cutoffMinuteUb: 0,
  khanAccount: "12345678",
  bundle2DiscountPct: 8,
  bundle3DiscountPct: 12,
  autoCancelPrepayHours: 72,
  smsWindowBeforeDays: 14,
  smsWindowAfterMinutes: 10,
};

const BASE_MS = 1_760_000_000_000;

const DAY_MS = 86_400_000;

const MIN_MS = 60_000;

const orderIdAt = (index: number): OrderId =>
  OrderId.make(`01940000-0010-7123-8000-${String(index).padStart(12, "0")}`);

const paymentIdAt = (index: number): PaymentId =>
  PaymentId.make(`01940000-0011-7123-8000-${String(index).padStart(12, "0")}`);

const isUnmatched = Predicate.isTagged("UnmatchedTransfer");

const isSkipped = Predicate.isTagged("CreditSkipped");

const isDuplicate = Predicate.isTagged("CreditDuplicate");

describe("khan-matcher pure reducer", () => {
  it("prevents double-counting regardless of manual-vs-SMS ordering across 1,000 runs", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 10_000, max: 500_000 }),
        fc.boolean(),
        fc.boolean(),
        fc.integer({ min: 0, max: 13 }),
        fc.integer({ min: 1, max: 5 }),
        (amount, manualFirst, usePhone, daysAgo, duplicateCount) => {
          const order: MatcherOrder = {
            id: orderIdAt(1),
            number: OrderNumber.make(10234),
            phone: "99112233",
            total: amount,
            cancelled: false,
            createdAtMs: BASE_MS,
          };

          const smsHappenedAt = BASE_MS + daysAgo * DAY_MS;
          const desc = usePhone ? "Tulbur 99112233" : "Order 10234";
          const sha = `sha-${amount}-${daysAgo}-${manualFirst ? "m" : "s"}`;

          const manualCmd = MatcherCommand.RecordManualTransfer({
            paymentId: paymentIdAt(1),
            orderId: order.id,
            amount,
          });

          const smsCmd = MatcherCommand.IngestSms({
            sha256: sha,
            amount,
            description: desc,
            happenedAtMs: smsHappenedAt,
            paymentId: paymentIdAt(2),
          });

          let state = emptyMatcherState([order]);
          const sequence = manualFirst ? [manualCmd, smsCmd] : [smsCmd, manualCmd];

          for (const cmd of sequence) {
            const res = reduceKhanMatcher(state, cmd, TEST_CONFIG);
            expect(res.ok).toBe(true);
            state = res.ok ? res.state : state;
          }

          let dupFlags = 0;

          for (let i = 0; i < duplicateCount; i += 1) {
            const replay = reduceKhanMatcher(state, smsCmd, TEST_CONFIG);

            dupFlags += Number(replay.ok && replay.events.some(isDuplicate));
            state = replay.ok ? replay.state : state;
          }

          expect(dupFlags).toBe(duplicateCount);
          expect(matcherOrderPaid(state, order.id)).toBe(amount);
          expect(state.payments.length).toBe(1);
          expect(state.credits.get(sha)?.matchedOrderId).toBe(order.id);
        },
      ),
      { numRuns: 1000 },
    );
  });

  it("enforces standalone token boundaries, time windows, ambiguity, and split pools", () => {
    expect(hasStandaloneToken("pay 10234 please", "10234")).toBe(true);
    expect(hasStandaloneToken("pay 102345 please", "10234")).toBe(false);
    expect(hasStandaloneToken("99112233", "99112233")).toBe(true);
    expect(hasStandaloneToken("199112233", "99112233")).toBe(false);

    const o1: MatcherOrder = {
      id: orderIdAt(10),
      number: OrderNumber.make(10234),
      phone: "99112233",
      total: 100_000,
      cancelled: false,
      createdAtMs: BASE_MS,
    };

    const o2: MatcherOrder = {
      id: orderIdAt(11),
      number: OrderNumber.make(10235),
      phone: "99112233",
      total: 100_000,
      cancelled: false,
      createdAtMs: BASE_MS,
    };

    const oldRes = reduceKhanMatcher(
      emptyMatcherState([o1]),
      MatcherCommand.IngestSms({
        sha256: "sha-old",
        amount: 100_000,
        description: "10234",
        happenedAtMs: BASE_MS + 15 * DAY_MS,
        paymentId: paymentIdAt(10),
      }),
      TEST_CONFIG,
    );

    expect(oldRes.ok ? oldRes.events.some(isUnmatched) : false).toBe(true);

    const futureRes = reduceKhanMatcher(
      emptyMatcherState([o1]),
      MatcherCommand.IngestSms({
        sha256: "sha-future",
        amount: 100_000,
        description: "10234",
        happenedAtMs: BASE_MS - 11 * MIN_MS,
        paymentId: paymentIdAt(11),
      }),
      TEST_CONFIG,
    );

    expect(futureRes.ok ? futureRes.events.some(isUnmatched) : false).toBe(true);

    const ambRes = reduceKhanMatcher(
      emptyMatcherState([o1, o2]),
      MatcherCommand.IngestSms({
        sha256: "sha-amb",
        amount: 100_000,
        description: "99112233",
        happenedAtMs: BASE_MS + 5 * MIN_MS,
        paymentId: paymentIdAt(12),
      }),
      TEST_CONFIG,
    );

    expect(ambRes.ok ? ambRes.events.some(isUnmatched) : false).toBe(true);

    const fracRes = reduceKhanMatcher(
      emptyMatcherState([o1]),
      MatcherCommand.IngestSms({
        sha256: "sha-frac",
        amount: 100.5,
        description: "10234",
        happenedAtMs: BASE_MS + 5 * MIN_MS,
        paymentId: paymentIdAt(13),
      }),
      TEST_CONFIG,
    );

    expect(fracRes.ok ? fracRes.events.some(isSkipped) : false).toBe(true);

    const split0 = emptyMatcherState([o1]);

    const split1 = reduceKhanMatcher(
      split0,
      MatcherCommand.IngestSms({
        sha256: "sha-split-1",
        amount: 40_000,
        description: "10234 part 1",
        happenedAtMs: BASE_MS + 5 * MIN_MS,
        paymentId: paymentIdAt(14),
      }),
      TEST_CONFIG,
    );

    expect(split1.ok).toBe(true);
    const splitState1 = split1.ok ? split1.state : split0;
    expect(matcherOrderPaid(splitState1, o1.id)).toBe(0);

    const split2 = reduceKhanMatcher(
      splitState1,
      MatcherCommand.IngestSms({
        sha256: "sha-split-2",
        amount: 60_000,
        description: "10234 part 2",
        happenedAtMs: BASE_MS + 10 * MIN_MS,
        paymentId: paymentIdAt(15),
      }),
      TEST_CONFIG,
    );

    expect(split2.ok && split2.state.payments.map((payment) => payment.id)).toEqual([
      paymentIdAt(14),
      paymentIdAt(15),
    ]);
    expect(split2.ok ? matcherOrderPaid(split2.state, o1.id) : -1).toBe(100_000);
  });
});
