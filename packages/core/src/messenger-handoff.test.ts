import { describe, expect, it } from "vite-plus/test";
import * as Predicate from "effect/Predicate";
import * as fc from "fast-check";

import {
  HandoffCommand,
  initialHandoffState,
  reduceMessengerHandoff,
} from "./messenger-handoff.ts";

const BASE_MS = 1_760_000_000_000;

const isAutoResumed = Predicate.isTagged("BotAutoResumed");

const isStaleTap = Predicate.isTagged("StaleTapIgnored");

const isHandoffAlert = Predicate.isTagged("TelegramHandoffAlert");

const isBotActive = Predicate.isTagged("BotActive");

const isPausedManual = Predicate.isTagged("PausedManual");

describe("messenger-handoff pure reducer", () => {
  it("never leaks internal notes and preserves pause/tap invariants across 1,000 runs", () => {
    const commandArb = fc.oneof(
      fc.record({
        kind: fc.constant("note" as const),
        secretToken: fc.string({ minLength: 4, maxLength: 16 }),
      }),
      fc.record({
        kind: fc.constant("customer" as const),
        text: fc.constantFrom("hi", "price?", "cancel my order", "photo"),
        intent: fc.constantFrom(
          "question" as const,
          "order" as const,
          "cancel_or_refund" as const,
          "ambiguous_photo" as const,
        ),
        tapKey: fc.option(fc.constantFrom("card-1", "card-2"), { nil: null }),
        dtMs: fc.integer({ min: 0, max: 120_000 }),
      }),
      fc.record({
        kind: fc.constant("bot" as const),
        text: fc.constantFrom("Hello!", "7,000 delivery"),
        dtMs: fc.integer({ min: 0, max: 120_000 }),
      }),
      fc.record({
        kind: fc.constant("human" as const),
        text: fc.constantFrom("Mom here"),
        pauseMs: fc.option(fc.integer({ min: 1000, max: 300_000 }), { nil: null }),
        dtMs: fc.integer({ min: 0, max: 120_000 }),
      }),
      fc.record({
        kind: fc.constant("tick" as const),
        dtMs: fc.integer({ min: 0, max: 400_000 }),
      }),
      fc.record({
        kind: fc.constant("resume" as const),
        dtMs: fc.integer({ min: 0, max: 60_000 }),
      }),
    );

    fc.assert(
      fc.property(fc.array(commandArb, { minLength: 1, maxLength: 30 }), (commands) => {
        let state = initialHandoffState(60_000);
        let nowMs = BASE_MS;
        const internalSecrets = new Set<string>();
        let violations = 0;

        for (const raw of commands) {
          let cmd: HandoffCommand;

          switch (raw.kind) {
            case "note": {
              const marker = `INTERNAL_NOTE_${internalSecrets.size}_${raw.secretToken}`;
              internalSecrets.add(marker);
              cmd = HandoffCommand.AddInternalNote({ text: marker, author: "owner", nowMs });
              break;
            }

            case "customer":
              nowMs += raw.dtMs;
              cmd = HandoffCommand.CustomerMessage({
                text: raw.text,
                intent: raw.intent,
                tapKey: raw.tapKey,
                nowMs,
              });
              break;

            case "bot":
              nowMs += raw.dtMs;
              cmd = HandoffCommand.BotReply({ text: raw.text, nowMs });
              break;

            case "human":
              nowMs += raw.dtMs;
              cmd = HandoffCommand.HumanReply({
                text: raw.text,
                pauseDurationMs: raw.pauseMs,
                reason: "human_takeover",
                nowMs,
              });
              break;

            case "tick":
              nowMs += raw.dtMs;
              cmd = HandoffCommand.ClockTick({ nowMs });
              break;

            case "resume":
              nowMs += raw.dtMs;
              cmd = HandoffCommand.ResumeBot({ nowMs });
              break;
          }

          const result = reduceMessengerHandoff(state, cmd);

          violations += result.ok
            ? result.state.outboundCustomerMessages.filter((outbound) =>
                internalSecrets.has(outbound.text),
              ).length
            : isBotActive(state.mode)
              ? 1
              : 0;

          state = result.ok ? result.state : state;
        }

        expect(violations).toBe(0);
      }),
      { numRuns: 1000 },
    );
  });

  it("expires timed pause on clock tick with zero messages and ignores stale taps", () => {
    const state0 = initialHandoffState(60_000);

    const human = reduceMessengerHandoff(
      state0,
      HandoffCommand.HumanReply({
        text: "checking stock",
        pauseDurationMs: 30_000,
        reason: "human_takeover",
        nowMs: BASE_MS,
      }),
    );

    expect(human.ok).toBe(true);
    const state1 = human.ok ? human.state : state0;

    const blockedBot = reduceMessengerHandoff(
      state1,
      HandoffCommand.BotReply({ text: "should not send", nowMs: BASE_MS + 10_000 }),
    );

    expect(blockedBot.ok).toBe(false);

    const tick = reduceMessengerHandoff(
      state1,
      HandoffCommand.ClockTick({ nowMs: BASE_MS + 30_000 }),
    );

    expect(tick.ok ? tick.events.some(isAutoResumed) : false).toBe(true);
    const state2 = tick.ok ? tick.state : state1;
    expect(isBotActive(state2.mode)).toBe(true);

    const tap1 = reduceMessengerHandoff(
      state2,
      HandoffCommand.CustomerMessage({
        text: "buy",
        intent: "order",
        tapKey: "card-abc",
        nowMs: BASE_MS + 31_000,
      }),
    );

    expect(tap1.ok).toBe(true);
    const state3 = tap1.ok ? tap1.state : state2;

    const tap2 = reduceMessengerHandoff(
      state3,
      HandoffCommand.CustomerMessage({
        text: "buy",
        intent: "order",
        tapKey: "card-abc",
        nowMs: BASE_MS + 40_000,
      }),
    );

    expect(tap2.ok ? tap2.events.some(isStaleTap) : false).toBe(true);
    const state4 = tap2.ok ? tap2.state : state3;

    const cancel = reduceMessengerHandoff(
      state4,
      HandoffCommand.CustomerMessage({
        text: "cancel please",
        intent: "cancel_or_refund",
        tapKey: null,
        nowMs: BASE_MS + 45_000,
      }),
    );

    expect(cancel.ok ? isPausedManual(cancel.state.mode) : false).toBe(true);
    expect(cancel.ok ? cancel.events.some(isHandoffAlert) : false).toBe(true);
  });
});
