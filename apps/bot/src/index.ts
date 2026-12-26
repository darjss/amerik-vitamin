import { DurableObject } from "cloudflare:workers";
import { Lifecycle } from "agents/lifecycle";
import type { LifecycleJobContext } from "agents/lifecycle";
import * as Data from "effect/Data";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Schedule from "effect/Schedule";
import * as Semaphore from "effect/Semaphore";

import type { BotEnv } from "../infra/worker";
import { createBrain, createHarness } from "./brain";
import { Chat, chatLayer, chatMemory } from "./chat-memory";
import type { Job, Visit } from "./chat-memory";
import { attend } from "./conversation";
import { followUp } from "./follow-up";
import { remindMom } from "./reminder";
import { saleReaderLayer } from "./sale-reader";
import { lookForSales } from "./sales";
import { settingsLayer } from "./settings";
import { Shop, shopLayer } from "./shop";
import { isSigned, logUnanswerable, readIncoming } from "./webhook";
import { messengerLayer } from "./zernio";

export class CustomerChat extends DurableObject<BotEnv> {
  private readonly runtime = ManagedRuntime.make(
    Layer.provideMerge(
      chatLayer(this.ctx.storage.kv, async (job, time) => {
        await this.lifecycle.jobs.push({ id: job, fn: job, time });
      }),
      Layer.mergeAll(
        shopLayer(this.env),
        messengerLayer(this.env),
        settingsLayer(this.env),
        saleReaderLayer(this.env),
      ),
    ),
  );

  private readonly harness = createHarness(this.env, (effect) => this.runtime.runPromise(effect));

  readonly lifecycle = Lifecycle.install(this).use(this.harness);

  private readonly brain = createBrain(this.harness, async () => {
    const { kv } = this.ctx.storage;
    const kept = chatMemory(kv).outlivesRebuild();
    await this.ctx.storage.deleteAll();
    kept.forEach(([key, value]) => kv.put(key, value));
    await this.ctx.storage.sync();
    this.ctx.abort("The bot's memory is rebuilt from Postgres");
  });

  private readonly attending = Semaphore.makeUnsafe(1);

  wake(visit: Visit) {
    return this.runtime.runPromise(
      Effect.flatMap(Chat, ({ planReminder }) => planReminder).pipe(
        Effect.andThen(attend(this.brain, visit)),
        this.attending.withPermits(1),
      ),
    );
  }

  onJob({ job }: LifecycleJobContext) {
    return this.runtime.runPromise(
      Match.value(job.fn).pipe(
        Match.when("lookForSales" satisfies Job, () =>
          lookForSales.pipe(this.attending.withPermits(1)),
        ),
        Match.when("followUp" satisfies Job, () => followUp.pipe(this.attending.withPermits(1))),
        Match.orElse(() => remindMom),
      ),
    );
  }
}

class WakeFailed extends Data.TaggedError("WakeFailed")<{ readonly cause: unknown }> {}

const wakeChat = (env: BotEnv, visit: Visit) =>
  Effect.tryPromise({
    try: () => env.CHAT.getByName(visit.chatId).wake(visit),
    catch: (cause) => new WakeFailed({ cause }),
  }).pipe(
    Effect.retry({ times: 3, schedule: Schedule.spaced("1 second") }),
    Effect.tapError((error) => Effect.logError("Chat wake failed", visit.chatId, error)),
    Effect.ignore({ log: true }),
  );

const recordIncoming = Effect.fn("bot.recordIncoming")(function* recordIncoming({
  customerName,
  conversationId,
  ...message
}: Option.Option.Value<ReturnType<typeof readIncoming>>) {
  const shop = yield* Shop;
  const { chatId } = yield* shop.recordChatMessage({ ...message, sender: "customer" });
  const { pageId, psid, writtenAt } = message;

  return { chatId, pageId, psid, writtenAt, conversationId, customerName };
});

const receive = Effect.fn("bot.receive")(function* receive(request: Request, env: BotEnv) {
  const body = yield* Effect.promise(() => request.text());

  const signed = yield* isSigned(
    body,
    request.headers.get("x-zernio-signature"),
    env.ZERNIO_WEBHOOK_SECRET,
  );

  return yield* signed
    ? Option.match(readIncoming(body, env), {
        onNone: () =>
          Effect.as(logUnanswerable(body, env), { response: new Response("ok"), visits: [] }),
        onSome: (message) =>
          Effect.map(recordIncoming(message), (visit) => ({
            response: new Response("ok"),
            visits: [visit],
          })),
      })
    : Effect.succeed({
        response: new Response("invalid signature", { status: 401 }),
        visits: [],
      });
});

const UNANSWERED_FOR_MS = 15_000;

const MESSENGER_WINDOW = { hours: 23 };

const wakeUnanswered = Effect.fn("bot.wakeUnanswered")(function* wakeUnanswered(env: BotEnv) {
  const shop = yield* Shop;
  const now = yield* DateTime.now;

  const waiting = yield* shop.listUnansweredMessages({
    writtenAfter: DateTime.toDateUtc(DateTime.subtract(now, MESSENGER_WINDOW)),
    writtenBefore: DateTime.toDateUtc(DateTime.subtract(now, { milliseconds: UNANSWERED_FOR_MS })),
    limit: 500,
  });

  const oldestFirst = new Map(
    waiting
      .toReversed()
      .map(({ chatId, pageId, psid, writtenAt }) => [chatId, { chatId, pageId, psid, writtenAt }]),
  );

  yield* Effect.forEach(oldestFirst.values(), (visit) => wakeChat(env, visit), {
    concurrency: 20,
    discard: true,
  });
});

export default {
  fetch: (request, env, ctx) =>
    new URL(request.url).pathname === "/webhook" && request.method === "POST"
      ? Effect.runPromise(
          receive(request, env).pipe(
            Effect.tapCause((cause) => Effect.logError("Webhook failed", cause)),
            Effect.catchCause(() =>
              Effect.succeed({ response: new Response("try again", { status: 500 }), visits: [] }),
            ),
            Effect.provide(shopLayer(env)),
          ),
        ).then(({ response, visits }) => {
          visits.map((visit) => ctx.waitUntil(Effect.runPromise(wakeChat(env, visit))));

          return response;
        })
      : Promise.resolve(new Response("not found", { status: 404 })),
  scheduled: (_event, env) =>
    Effect.runPromise(wakeUnanswered(env).pipe(Effect.provide(shopLayer(env)))),
} satisfies ExportedHandler<BotEnv>;
