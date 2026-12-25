import { type ChatDriver, ChatStep } from "@amerik/contracts";
import * as DateTime from "effect/DateTime";
import * as Match from "effect/Match";

const MOM_KEEPS_CHAT = { minutes: 5 };

export const nextStep = (driver: ChatDriver, now: DateTime.Utc) =>
  Match.valueTags(driver, {
    Bot: (): ChatStep => ChatStep.cases.Answer.make({}),
    Mom: ({ lastAt }): ChatStep => {
      const botReturns = DateTime.add(DateTime.fromDateUnsafe(lastAt), MOM_KEEPS_CHAT);

      return DateTime.isGreaterThanOrEqualTo(now, botReturns)
        ? ChatStep.cases.Answer.make({})
        : ChatStep.cases.WakeAt.make({ at: DateTime.toDateUtc(botReturns) });
    },
  });
