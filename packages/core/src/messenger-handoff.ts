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
      const lastSeen = tapKey !== null ? current.seenTapKeys.get(tapKey) : undefined;

      const isStale =
        tapKey !== null && lastSeen !== undefined && nowMs - lastSeen < current.tapDedupeWindowMs;

      return isStale
        ? reducerOk(current, [...expired.events, HandoffEvent.StaleTapIgnored({ tapKey })])
        : (() => {
            const seenTapKeys = new Map(current.seenTapKeys);
            const _recorded = tapKey !== null ? seenTapKeys.set(tapKey, nowMs) : undefined;

            const acceptedEvents: Array<HandoffEvent> = [
              ...expired.events,
              HandoffEvent.CustomerMessageAccepted({ text, intent }),
            ];

            return intent === "cancel_or_refund" || intent === "ambiguous_photo"
              ? reducerOk(
                  { ...current, seenTapKeys, mode: HandoffMode.PausedManual({ reason: intent }) },
                  [
                    ...acceptedEvents,
                    HandoffEvent.BotPaused({ manual: true, reason: intent, resumeAtMs: null }),
                    HandoffEvent.TelegramHandoffAlert({ reason: intent, text }),
                  ],
                )
              : reducerOk({ ...current, seenTapKeys }, acceptedEvents);
          })();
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

      return blockedReason !== null
        ? reducerErr(HandoffError.BotPaused({ reason: blockedReason }))
        : reducerOk(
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
