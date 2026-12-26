import { ChatOperationId } from "@amerik/contracts";
import type { ChatOrder } from "@amerik/contracts";
import * as Array from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { Chat, FOLLOW_UP_AFTER_MS } from "./chat-memory";
import {
  findProduct,
  getChat,
  isBasketReady,
  listOrders,
  say,
  sendSummary,
  soldOut,
} from "./checkout";
import { followUpText } from "./copy";
import { catchUp } from "./deliver";
import type { StoredMessage } from "./deliver";
import { nextShopHour } from "./reminder";
import { BotSettings } from "./settings";

const HOUR_MS = 60 * 60_000;

const MESSENGER_WINDOW_MS = 23 * HOUR_MS;

const SETTLED_FOR_MS = 7 * 24 * HOUR_MS;

const LAST_WORDS = 3;

const ASKED_TO_ORDER = /хаяг|утс|тоот|зөв бол|авах уу|хүргүүлэх/iu;

const NOT_THE_MOMENT =
  /шалгаад хэлье|storepay|ирээд авч болно|очиж авах|хүргэлтийн бүсээс гадна|дууссан|байхгүй|эмч/iu;

const WANTS_QUIET =
  /очиж|ochij|бодо|бодъ|дараа|маргааш|цалин|хэрэггүй|болино|больё|больё|болих|болилоо|авахгүй|үнэтэй|зүгээр|баярла|асуугаад|асууя|ярилцаад|уучлаарай|өөр газ|авчихсан|авсан|ойлголоо|мэдэгд|эргээд|холбогд|үзье|үзээд|bodo|bodyo|daraa|margaash|tsalin|here?ggui|heregui|heregg?ui|bolino|boliy|bolih|boliloo|avahgui|awahgui|unetei|zugeer|zvgeer|bayarla|bayrla|asuugaad|asuuya|yariltsaad|uuchlaa?rai|uur gaz|avchihsan|avsan|awsan|oilgol|medegd|ergeed|ergej|holbogd|uzy|uzii|uzeed|later|thank/iu;

const isSettled = (
  page: ReadonlyArray<StoredMessage>,
  orders: ReadonlyArray<typeof ChatOrder.Type>,
  now: number,
) => {
  const isRecent = (at: Date) => now - at.getTime() < SETTLED_FOR_MS;

  return (
    orders.some(({ createdAt }) => isRecent(createdAt)) ||
    page.some(({ sender, writtenAt }) => sender === "mom" && isRecent(writtenAt))
  );
};

const wentQuiet = (page: ReadonlyArray<StoredMessage>, last: StoredMessage) => {
  const said = page.flatMap(({ sender, text }) => (sender === "customer" ? [text ?? ""] : []));

  const answer = page
    .slice(page.indexOf(last) + 1)
    .map(({ text }) => text ?? "")
    .join("\n");

  return (
    ASKED_TO_ORDER.test(answer) &&
    !NOT_THE_MOMENT.test(answer) &&
    !said.slice(-LAST_WORDS).some((text) => WANTS_QUIET.test(text))
  );
};

const nudge = Effect.fn("bot.nudge")(function* nudge() {
  const { memory, thread } = yield* Chat;
  const { chatId } = yield* thread;
  const { basket } = yield* getChat();

  const found = yield* Effect.forEach(basket.lines, ({ productId }) => findProduct(productId));
  const products = Array.getSomes(found);
  const isInStock = products.length === found.length && !products.some(soldOut);
  const cause = { operationId: ChatOperationId.make(`${chatId}:follow-up`), answersId: null };

  const send = Effect.suspend(() => {
    memory.put("followedUp", true);

    return isBasketReady(basket) ? sendSummary(cause) : say(followUpText(products, basket), cause);
  });

  yield* send.pipe(Effect.when(Effect.succeed(isInStock)));
});

const considerNudge = Effect.fn("bot.considerNudge")(function* considerNudge(
  page: ReadonlyArray<StoredMessage>,
  last: StoredMessage,
  now: number,
) {
  const { memory } = yield* Chat;
  const isLeftForMom = now - (memory.get("askedMomAt") ?? 0) < SETTLED_FOR_MS;

  const isWelcome =
    memory.get("followedUp") !== true &&
    !isLeftForMom &&
    now - last.writtenAt.getTime() < MESSENGER_WINDOW_MS &&
    wentQuiet(page, last) &&
    !isSettled(page, yield* listOrders(), now);

  yield* nudge().pipe(Effect.when(Effect.succeed(isWelcome)));
});

const lookAtSilence = Effect.fn("bot.lookAtSilence")(function* lookAtSilence(now: DateTime.Utc) {
  const page = yield* catchUp;
  const nowMs = DateTime.toEpochMillis(now);

  return yield* Option.match(
    Option.fromNullishOr(page.findLast(({ sender }) => sender === "customer")),
    {
      onNone: () => Effect.succeed(undefined),
      onSome: (last) => {
        const dueAt = Math.max(last.writtenAt.getTime() + FOLLOW_UP_AFTER_MS, nextShopHour(now));

        return dueAt > nowMs
          ? Effect.succeed({ rescheduleAt: dueAt })
          : considerNudge(page, last, nowMs).pipe(Effect.as(undefined));
      },
    },
  );
});

export const followUp = Effect.gen(function* followUp() {
  const { isFollowUpOn } = yield* BotSettings;
  const now = yield* DateTime.now;

  return yield* isFollowUpOn
    ? lookAtSilence(now).pipe(
        Effect.tapError((error) => Effect.logWarning("Follow-up not sent", error)),
        Effect.orElseSucceed(() => undefined),
      )
    : Effect.succeed(undefined);
});
