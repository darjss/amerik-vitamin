import { MessengerEventId } from "@amerik/contracts";
import type { ChatOperationId, MessengerPageId } from "@amerik/contracts";
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import type { BotEnv } from "../infra/worker";

export const ConversationId = Schema.NonEmptyString.pipe(Schema.brand("ConversationId"));

export type ConversationId = typeof ConversationId.Type;

export const AdId = Schema.NonEmptyString.pipe(Schema.brand("AdId"));

export type AdId = typeof AdId.Type;

const ListedMessage = Schema.Struct({
  id: MessengerEventId,
  direction: Schema.Literals(["incoming", "outgoing"]),
  message: Schema.optional(Schema.NullOr(Schema.String)),
  createdAt: Schema.DateFromString,
  sentVia: Schema.optional(Schema.NullOr(Schema.String)),
  attachments: Schema.optional(
    Schema.Array(
      Schema.Struct({
        type: Schema.optional(Schema.String),
        url: Schema.optional(Schema.NullOr(Schema.String)),
        subject: Schema.optional(Schema.NullOr(Schema.String)),
        payload: Schema.optional(Schema.Json),
      }),
    ),
  ),
});

export type ListedMessage = typeof ListedMessage.Type;

const MessageList = Schema.Struct({ messages: Schema.Array(ListedMessage) });

const ConversationList = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id: ConversationId,
      participantId: Schema.optional(Schema.NullOr(Schema.String)),
    }),
  ),
});

const AdTree = Schema.Struct({
  campaigns: Schema.Array(
    Schema.Struct({
      adSets: Schema.Array(
        Schema.Struct({
          ads: Schema.Array(
            Schema.Struct({
              platformAdId: AdId,
              name: Schema.String,
              creative: Schema.optional(
                Schema.NullOr(Schema.Struct({ name: Schema.optional(Schema.String) })),
              ),
            }),
          ),
        }),
      ),
    }),
  ),
});

const SendReceipt = Schema.Struct({
  data: Schema.optional(Schema.Struct({ messageId: Schema.optional(MessengerEventId) })),
});

type Button = { readonly title: string; readonly payload: string };

export type Card = {
  readonly title: string;
  readonly subtitle: string;
  readonly imageUrl: string | undefined;
  readonly button: Button | undefined;
};

export type Outgoing = Data.TaggedEnum<{
  Text: {
    readonly text: string;
    readonly buttons?: ReadonlyArray<Button>;
    readonly quickReplies?: ReadonlyArray<Button>;
  };
  Photo: { readonly url: string };
  Cards: { readonly cards: ReadonlyArray<Card> };
}>;

export const Outgoing = Data.taggedEnum<Outgoing>();

export type SendResult = Data.TaggedEnum<{
  Delivered: { readonly eventId: MessengerEventId | null };
  Unsure: {};
  Refused: { readonly status: number };
}>;

export const SendResult = Data.taggedEnum<SendResult>();

class ConversationMissing extends Data.TaggedError("ConversationMissing")<{
  readonly psid: string;
}> {}

class StillBusy extends Data.TaggedError("StillBusy")<{ readonly status: number }> {}

const postback = ({ title, payload }: Button) => ({ type: "postback", title, payload });

const requestBody = Outgoing.$match({
  Text: ({ text, buttons, quickReplies }) => ({
    message: text,
    buttons: buttons?.map(postback),
    quickReplies,
  }),
  Photo: ({ url }) => ({ attachmentType: "image", attachmentUrl: url }),
  Cards: ({ cards }) => ({
    template: {
      type: "generic",
      imageAspectRatio: "square",
      elements: cards.map(({ title, subtitle, imageUrl, button }) => ({
        title,
        subtitle,
        imageUrl,
        buttons: button === undefined ? undefined : [postback(button)],
      })),
    },
  }),
});

type Thread = { readonly pageId: MessengerPageId; readonly conversationId: ConversationId };

const makeMessenger = Effect.fn("zernio.make")(function* makeMessenger(env: BotEnv) {
  const http = (yield* HttpClient.HttpClient).pipe(
    HttpClient.mapRequest((request) =>
      request.pipe(
        HttpClientRequest.prependUrl(env.ZERNIO_BASE_URL),
        HttpClientRequest.bearerToken(env.ZERNIO_API_KEY),
      ),
    ),
  );

  const path = ({ conversationId }: Thread) =>
    `/v1/inbox/conversations/${encodeURIComponent(conversationId)}`;

  const list = Effect.fn("zernio.list")(function* list(thread: Thread) {
    const response = yield* http
      .get(`${path(thread)}/messages`, {
        urlParams: { accountId: thread.pageId, sortOrder: "desc", limit: "50" },
      })
      .pipe(
        Effect.flatMap(HttpClientResponse.filterStatusOk),
        Effect.flatMap(HttpClientResponse.schemaBodyJson(MessageList)),
        Effect.timeout("10 seconds"),
      );

    return response.messages.toSorted((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  });

  const findConversation = Effect.fn("zernio.findConversation")(function* findConversation(
    pageId: MessengerPageId,
    psid: string,
  ) {
    const { data } = yield* http
      .get("/v1/inbox/conversations", { urlParams: { accountId: pageId, limit: "100" } })
      .pipe(
        Effect.flatMap(HttpClientResponse.filterStatusOk),
        Effect.flatMap(HttpClientResponse.schemaBodyJson(ConversationList)),
        Effect.timeout("10 seconds"),
      );

    const found = data.find(({ participantId }) => participantId === psid);

    return (yield* Effect.fromNullishOr(found).pipe(
      Effect.mapError(() => new ConversationMissing({ psid })),
    )).id;
  });

  const send = Effect.fn("zernio.send")(function* send(
    thread: Thread,
    message: Outgoing,
    operationId: ChatOperationId,
  ) {
    const attempt = HttpClientRequest.post(`${path(thread)}/messages`).pipe(
      HttpClientRequest.setHeader("Idempotency-Key", operationId),
      HttpClientRequest.bodyJsonUnsafe({ accountId: thread.pageId, ...requestBody(message) }),
      http.execute,
      Effect.flatMap((response) =>
        Match.value(response.status).pipe(
          Match.when(
            (status) => status < 300,
            () =>
              HttpClientResponse.schemaBodyJson(SendReceipt)(response).pipe(
                Effect.map(({ data }) =>
                  SendResult.Delivered({ eventId: data?.messageId ?? null }),
                ),
                Effect.orElseSucceed(() => SendResult.Delivered({ eventId: null })),
              ),
          ),
          Match.whenOr(409, 429, (status) => Effect.fail(new StillBusy({ status }))),
          Match.when(
            (status) => status >= 500,
            () => Effect.succeed(SendResult.Unsure()),
          ),
          Match.orElse((status) => Effect.succeed(SendResult.Refused({ status }))),
        ),
      ),
      Effect.timeout("30 seconds"),
    );

    return yield* attempt.pipe(
      Effect.retry({
        while: (error) => error instanceof StillBusy,
        times: 3,
        schedule: Schedule.spaced("2 seconds"),
      }),
      Effect.catchTags({
        StillBusy: ({ status }) =>
          Effect.succeed(status === 409 ? SendResult.Unsure() : SendResult.Refused({ status })),
      }),
      Effect.orElseSucceed(() => SendResult.Unsure()),
    );
  });

  const typing = Effect.fn("zernio.typing")(function* typing(thread: Thread) {
    yield* HttpClientRequest.post(`${path(thread)}/typing`).pipe(
      HttpClientRequest.bodyJsonUnsafe({ accountId: thread.pageId }),
      http.execute,
      Effect.timeout("3 seconds"),
      Effect.ignore({ log: true }),
    );
  });

  const adText = Effect.fn("zernio.adText")(function* adText(adId: AdId) {
    const { campaigns } = yield* http
      .get("/v1/ads/tree", { urlParams: { search: adId } })
      .pipe(
        Effect.flatMap(HttpClientResponse.filterStatusOk),
        Effect.flatMap(HttpClientResponse.schemaBodyJson(AdTree)),
        Effect.timeout("5 seconds"),
      );

    const ad = campaigns
      .flatMap((campaign) => campaign.adSets)
      .flatMap((adSet) => adSet.ads)
      .find(({ platformAdId }) => platformAdId === adId);

    return ad === undefined ? "" : `${ad.name} ${ad.creative?.name ?? ""}`;
  });

  return { list, findConversation, send, typing, adText };
});

export class Messenger extends Context.Service<
  Messenger,
  Effect.Success<ReturnType<typeof makeMessenger>>
>()("amerik/bot/Messenger") {}

export const messengerLayer = (env: BotEnv) =>
  Layer.effect(Messenger, makeMessenger(env)).pipe(Layer.provide(FetchHttpClient.layer));
