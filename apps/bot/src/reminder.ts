import { ChatOperationId } from "@amerik/contracts";
import * as Array from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";

import { Chat, MOM_ANSWERS_WITHIN_MS } from "./chat-memory";
import type { Handoff } from "./chat-memory";
import { getChat } from "./checkout";
import { catchUp, tellMom } from "./deliver";

const UB_OFFSET_MS = 8 * 60 * 60_000;

export const RETRY_MS = 60_000;

export const nextShopHour = (now: DateTime.Utc) => {
  const today = DateTime.startOf(DateTime.setZoneOffset(now, UB_OFFSET_MS), "day");
  const opens = DateTime.add(today, { hours: 9 });
  const closes = DateTime.add(today, { hours: 21 });
  const next = DateTime.isLessThan(now, opens) ? opens : DateTime.add(opens, { days: 1 });

  return DateTime.toEpochMillis(
    DateTime.isGreaterThanOrEqualTo(now, opens) && DateTime.isLessThan(now, closes) ? now : next,
  );
};

const sendReminder = Effect.fn("bot.sendReminder")(function* sendReminder(
  waiting: Array.NonEmptyReadonlyArray<Handoff>,
) {
  const { memory, thread } = yield* Chat;
  const { chatId } = yield* thread;
  const notes = waiting.map(({ note }) => note).join("\n");

  yield* tellMom(
    ChatOperationId.make(`${chatId}:remind:${waiting[0].operationId}`),
    `энэ чатад хариу бичээгүй байна, харилцагч хүлээж байгаа.\n${notes}`,
  );

  const reminded = new Set(waiting.map(({ operationId }) => operationId));

  memory.put(
    "handoffs",
    (memory.get("handoffs") ?? []).filter(({ operationId }) => !reminded.has(operationId)),
  );
});

const checkHandoffs = Effect.fn("bot.checkHandoffs")(function* checkHandoffs(now: DateTime.Utc) {
  const { memory } = yield* Chat;
  yield* catchUp;
  const { driver } = yield* getChat();

  const momWroteAt = Match.valueTags(driver, {
    Bot: () => 0,
    Mom: ({ lastAt }) => lastAt.getTime(),
  });

  const waiting = (memory.get("handoffs") ?? []).filter(({ at }) => at > momWroteAt);
  memory.put("handoffs", waiting);

  return yield* Array.match(waiting, {
    onEmpty: () => Effect.succeed(undefined),
    onNonEmpty: (handoffs) => {
      const dueAt = Math.max(handoffs[0].at + MOM_ANSWERS_WITHIN_MS, nextShopHour(now));

      return dueAt > DateTime.toEpochMillis(now)
        ? Effect.succeed({ rescheduleAt: dueAt })
        : sendReminder(handoffs).pipe(Effect.as(undefined));
    },
  });
});

export const remindMom = Effect.gen(function* remindMom() {
  const now = yield* DateTime.now;

  return yield* checkHandoffs(now).pipe(
    Effect.tapCause((cause) => Effect.logWarning("Reminder for mom failed", cause)),
    Effect.catchCause(() =>
      Effect.succeed({ rescheduleAt: DateTime.toEpochMillis(now) + RETRY_MS }),
    ),
  );
});
