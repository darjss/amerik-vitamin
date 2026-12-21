import * as Data from "effect/Data";

import { reducerErr, reducerOk } from "./ports.ts";
import type { ReducerResult } from "./ports.ts";

export type HandoffMode = Data.TaggedEnum<{
  readonly BotActive: Record<never, never>;
  readonly PausedTimed: { readonly resumeAtMs: number; readonly reason: string };
  readonly PausedManual: { readonly reason: string };
}>;

export const HandoffMode = Data.taggedEnum<HandoffMode>();

export interface InternalNote {
  readonly text: string;
  readonly author: string;
  readonly createdAtMs: number;
}

export interface OutboundCustomerMessage {
  readonly text: string;
  readonly sender: "bot" | "human";
  readonly createdAtMs: number;
}

export interface HandoffState {
  readonly mode: HandoffMode;
  readonly internalNotes: ReadonlyArray<InternalNote>;
  readonly outboundCustomerMessages: ReadonlyArray<OutboundCustomerMessage>;
  /** Card tap dedupe keys mapped to the timestamp they were last accepted. */
  readonly seenTapKeys: ReadonlyMap<string, number>;
  readonly tapDedupeWindowMs: number;
}

export const initialHandoffState = (tapDedupeWindowMs = 60_000): HandoffState => ({
  mode: HandoffMode.BotActive(),
  internalNotes: [],
  outboundCustomerMessages: [],
  seenTapKeys: new Map(),
  tapDedupeWindowMs,
});

export type CustomerIntent = "question" | "order" | "cancel_or_refund" | "ambiguous_photo";

export type HandoffCommand = Data.TaggedEnum<{
  readonly ClockTick: { readonly nowMs: number };
  readonly CustomerMessage: {
    readonly text: string;
    readonly intent: CustomerIntent;
    readonly tapKey: string | null;
    readonly nowMs: number;
  };
  readonly AddInternalNote: {
    readonly text: string;
    readonly author: string;
    readonly nowMs: number;
  };
  readonly BotReply: {
    readonly text: string;
    readonly nowMs: number;
  };
  readonly HumanReply: {
    readonly text: string;
    readonly pauseDurationMs: number | null;
    readonly reason: string;
    readonly nowMs: number;
  };
  readonly ResumeBot: {
    readonly nowMs: number;
  };
}>;

export const HandoffCommand = Data.taggedEnum<HandoffCommand>();

export type HandoffEvent = Data.TaggedEnum<{
  readonly BotAutoResumed: { readonly nowMs: number };
  readonly BotResumed: { readonly nowMs: number };
  readonly BotPaused: {
    readonly manual: boolean;
    readonly reason: string;
    readonly resumeAtMs: number | null;
  };
  readonly TelegramHandoffAlert: { readonly reason: string; readonly text: string };
  readonly CustomerMessageAccepted: { readonly text: string; readonly intent: CustomerIntent };
  readonly StaleTapIgnored: { readonly tapKey: string };
  readonly InternalNoteAdded: { readonly text: string };
  readonly OutboundSent: { readonly sender: "bot" | "human"; readonly text: string };
}>;

export const HandoffEvent = Data.taggedEnum<HandoffEvent>();

export type HandoffError = Data.TaggedEnum<{
  readonly BotPaused: { readonly reason: string };
}>;

export const HandoffError = Data.taggedEnum<HandoffError>();

const expirePauseIfDue = (
  state: HandoffState,
  nowMs: number,
): { readonly state: HandoffState; readonly events: ReadonlyArray<HandoffEvent> } =>
  HandoffMode.$match(state.mode, {
    BotActive: () => ({ state, events: [] }),
    PausedManual: () => ({ state, events: [] }),
    PausedTimed: ({ resumeAtMs }) =>
      nowMs >= resumeAtMs
        ? {
            state: { ...state, mode: HandoffMode.BotActive() },
            events: [HandoffEvent.BotAutoResumed({ nowMs })],
          }
        : { state, events: [] },
  });

/**
 * Pure synchronous Messenger handoff state machine reducer (`SCARS.md` #9, Decision #18).
 * Guarantees internal notes never leak into `outboundCustomerMessages`, timed pauses
 * expire on `ClockTick` without needing a customer message, and duplicate card taps
 * within `tapDedupeWindowMs` are ignored.
 */
export const reduceMessengerHandoff = (
  state: HandoffState,
  cmd: HandoffCommand,
): ReducerResult<HandoffState, HandoffEvent, HandoffError> =>
  HandoffCommand.$match(cmd, {
    ClockTick: ({ nowMs }) => {
      const expired = expirePauseIfDue(state, nowMs);

      return reducerOk(expired.state, expired.events);
    },

    CustomerMessage: ({ text, intent, tapKey, nowMs }) => {
      const expired = expirePauseIfDue(state, nowMs);
      const current = expired.state;
      const events: Array<HandoffEvent> = [...expired.events];

      if (tapKey !== null) {
        const lastSeen = current.seenTapKeys.get(tapKey);

        if (lastSeen !== undefined && nowMs - lastSeen < current.tapDedupeWindowMs) {
          events.push(HandoffEvent.StaleTapIgnored({ tapKey }));

          return reducerOk(current, events);
        }
      }

      const seenTapKeys = new Map(current.seenTapKeys);

      if (tapKey !== null) {
        seenTapKeys.set(tapKey, nowMs);
      }

      events.push(HandoffEvent.CustomerMessageAccepted({ text, intent }));

      if (intent === "cancel_or_refund" || intent === "ambiguous_photo") {
        const reason = intent;
        events.push(HandoffEvent.BotPaused({ manual: true, reason, resumeAtMs: null }));
        events.push(HandoffEvent.TelegramHandoffAlert({ reason, text }));

        return reducerOk(
          { ...current, seenTapKeys, mode: HandoffMode.PausedManual({ reason }) },
          events,
        );
      }

      return reducerOk({ ...current, seenTapKeys }, events);
    },

    AddInternalNote: ({ text, author, nowMs }) =>
      reducerOk(
        {
          ...state,
          internalNotes: [...state.internalNotes, { text, author, createdAtMs: nowMs }],
        },
        [HandoffEvent.InternalNoteAdded({ text })],
      ),

    BotReply: ({ text, nowMs }) => {
      const expired = expirePauseIfDue(state, nowMs);
      const current = expired.state;

      const blockedReason = HandoffMode.$match(current.mode, {
        BotActive: () => null,
        PausedTimed: ({ reason }) => reason,
        PausedManual: ({ reason }) => reason,
      });

      if (blockedReason !== null) {
        return reducerErr(HandoffError.BotPaused({ reason: blockedReason }));
      }

      return reducerOk(
        {
          ...current,
          outboundCustomerMessages: [
            ...current.outboundCustomerMessages,
            { text, sender: "bot" as const, createdAtMs: nowMs },
          ],
        },
        [...expired.events, HandoffEvent.OutboundSent({ sender: "bot", text })],
      );
    },

    HumanReply: ({ text, pauseDurationMs, reason, nowMs }) => {
      const nextMode =
        pauseDurationMs !== null
          ? HandoffMode.PausedTimed({ resumeAtMs: nowMs + pauseDurationMs, reason })
          : HandoffMode.PausedManual({ reason });

      const resumeAtMs = pauseDurationMs !== null ? nowMs + pauseDurationMs : null;

      return reducerOk(
        {
          ...state,
          mode: nextMode,
          outboundCustomerMessages: [
            ...state.outboundCustomerMessages,
            { text, sender: "human" as const, createdAtMs: nowMs },
          ],
        },
        [
          HandoffEvent.OutboundSent({ sender: "human", text }),
          HandoffEvent.BotPaused({ manual: pauseDurationMs === null, reason, resumeAtMs }),
        ],
      );
    },

    ResumeBot: ({ nowMs }) =>
      reducerOk({ ...state, mode: HandoffMode.BotActive() }, [HandoffEvent.BotResumed({ nowMs })]),
  });
