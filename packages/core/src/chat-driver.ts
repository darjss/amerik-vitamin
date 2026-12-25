import { type ChatDriver, ChatStep } from "@amerik/contracts";
import * as DateTime from "effect/DateTime";
import * as Match from "effect/Match";

const MOM_KEEPS_CHAT = { minutes: 5 };

const MOM_CLOSES_SALE = { minutes: 20 };

export const nextStep = (driver: ChatDriver, now: DateTime.Utc) =>
  Match.valueTags(driver, {
    Bot: (): ChatStep => ChatStep.cases.Answer.make({}),
    Mom: ({ lastAt, isClosingSale }): ChatStep => {
      const botReturns = DateTime.add(
        DateTime.fromDateUnsafe(lastAt),
        isClosingSale ? MOM_CLOSES_SALE : MOM_KEEPS_CHAT,
      );

      return DateTime.isGreaterThanOrEqualTo(now, botReturns)
        ? ChatStep.cases.Answer.make({})
        : ChatStep.cases.WakeAt.make({ at: DateTime.toDateUtc(botReturns) });
    },
  });
