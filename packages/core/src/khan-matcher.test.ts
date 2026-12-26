import { OrderNumber } from "@amerik/contracts";
import * as DateTime from "effect/DateTime";
import { expect, it } from "vite-plus/test";

import { khanCandidates } from "./khan-matcher.ts";

const config = {
  deliveryFee: 7000,
  cutoffHourUb: 11,
  cutoffMinuteUb: 0,
  khanAccount: "12345678",
  bundle2DiscountPct: 8,
  bundle3DiscountPct: 12,
  chatDeliveryFee: 5_000,
  autoCancelPrepayHours: 72,
  smsWindowBeforeDays: 14,
  smsWindowAfterMinutes: 10,
};

const PLACED_AT = DateTime.toDateUtc(DateTime.makeUnsafe(1_760_000_000_000));

const orders = [10234, 10235].map((number) => ({
  number: OrderNumber.make(number),
  phone: "99112233",
  createdAt: PLACED_AT,
}));

it.each([
  ["pay 10234 please", 1],
  ["pay 102345 please", 0],
  ["99112233", 2],
  ["10234 99112233", 1],
  ["199112233", 0],
])("matches whole numbers only, an order number before a phone: %s", (description, count) => {
  expect(khanCandidates(orders, { description, happenedAt: PLACED_AT }, config)).toHaveLength(
    count,
  );
});
