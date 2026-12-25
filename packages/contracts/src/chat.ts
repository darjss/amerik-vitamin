import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";

import {
  ChatId,
  ChatMessageId,
  ChatOperationId,
  MessengerEventId,
  MessengerPageId,
  OrderId,
  OrderNumber,
  ProductId,
} from "./ids.ts";
import { OrderSummary, PaymentTerms, Phone, Tugrik } from "./order.ts";
import { StoreOrderLineInput } from "./storefront.ts";

export const ChatSender = Schema.Literals(["customer", "bot", "mom"]);

export const ChatSendStatus = Schema.Literals(["reserved", "sent", "uncertain"]);

export const ChatAttachment = Schema.Struct({
  type: Schema.NonEmptyString,
  url: Schema.NullOr(Schema.String),
});

export type ChatAttachment = typeof ChatAttachment.Type;

export const ChatDriver = Schema.TaggedUnion({
  Bot: {},
  Mom: { lastAt: Schema.Date, isClosingSale: Schema.Boolean },
});

export type ChatDriver = typeof ChatDriver.Type;

export const ChatStep = Schema.TaggedUnion({
  Answer: {},
  WakeAt: { at: Schema.Date },
});

export type ChatStep = typeof ChatStep.Type;

export const RecordChatMessage = Schema.Struct({
  pageId: MessengerPageId,
  psid: Schema.NonEmptyString,
  eventId: MessengerEventId,
  sender: ChatSender,
  text: Schema.NullOr(Schema.String),
  attachments: Schema.Array(ChatAttachment),
  writtenAt: Schema.Date,
});

export type RecordChatMessage = typeof RecordChatMessage.Type;

export const RecordedChatMessage = Schema.Struct({
  chatId: ChatId,
  messageId: ChatMessageId,
  isNew: Schema.Boolean,
  next: ChatStep,
});

export type ChatBasketLine = typeof StoreOrderLineInput.Type;

export const ChatBasket = Schema.Struct({
  lines: Schema.Array(StoreOrderLineInput),
  phone: Schema.NullOr(Phone),
  address: Schema.NullOr(Schema.String),
  quotedTotal: Schema.NullOr(Tugrik),
});

export const SaveChatBasket = Schema.Struct({ chatId: ChatId, ...ChatBasket.fields });

export type SaveChatBasket = typeof SaveChatBasket.Type;

export const ChatAction = Schema.Struct({ chatId: ChatId });

export type ChatAction = typeof ChatAction.Type;

export const ChatView = Schema.Struct({
  id: ChatId,
  pageId: MessengerPageId,
  psid: Schema.NonEmptyString,
  driver: ChatDriver,
  next: ChatStep,
  basket: ChatBasket,
  isAddressUnserved: Schema.Boolean,
  deliveryFee: Tugrik,
});

export const ReserveChatSend = Schema.Struct({
  chatId: ChatId,
  operationId: ChatOperationId,
  text: Schema.NullOr(Schema.String),
  attachments: Schema.Array(ChatAttachment),
  answersId: Schema.NullOr(ChatMessageId),
});

export type ReserveChatSend = typeof ReserveChatSend.Type;

export const SettleChatSend = Schema.Struct({
  chatId: ChatId,
  operationId: ChatOperationId,
  outcome: Schema.TaggedUnion({
    Sent: { eventId: Schema.NullOr(MessengerEventId) },
    Uncertain: {},
  }),
});

export type SettleChatSend = typeof SettleChatSend.Type;

const PageSize = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 500 }));

export const ListUnansweredMessages = Schema.Struct({
  writtenAfter: Schema.Date,
  writtenBefore: Schema.Date,
  limit: PageSize,
});

export type ListUnansweredMessages = typeof ListUnansweredMessages.Type;

export const UnansweredMessage = Schema.Struct({
  chatId: ChatId,
  pageId: MessengerPageId,
  psid: Schema.NonEmptyString,
  messageId: ChatMessageId,
  eventId: Schema.NullOr(MessengerEventId),
  writtenAt: Schema.Date,
  hasUnsettledSend: Schema.Boolean,
});

export const ListChatMessages = Schema.Struct({
  chatId: ChatId,
  before: Schema.optional(Schema.Struct({ id: ChatMessageId, writtenAt: Schema.Date })),
  limit: PageSize,
});

export type ListChatMessages = typeof ListChatMessages.Type;

export const ChatMessage = Schema.Struct({
  id: ChatMessageId,
  sender: ChatSender,
  eventId: Schema.NullOr(MessengerEventId),
  operationId: Schema.NullOr(ChatOperationId),
  sendStatus: Schema.NullOr(ChatSendStatus),
  text: Schema.NullOr(Schema.String),
  attachments: Schema.Array(ChatAttachment),
  writtenAt: Schema.Date,
});

export const AgreedSale = Schema.Struct({
  agreedAt: Schema.Date,
  lines: Schema.NonEmptyArray(Schema.Struct({ ...StoreOrderLineInput.fields, unitPrice: Tugrik })),
  phone: Phone,
  address: Schema.NullOr(Schema.String),
  deliveryFee: Tugrik,
});

export type AgreedSale = typeof AgreedSale.Type;

export const PlaceChatOrder = Schema.Struct({
  chatId: ChatId,
  operationId: ChatOperationId,
  closedBy: Schema.Literals(["bot", "mom"]),
  agreedTotal: Tugrik,
  terms: PaymentTerms,
  fulfillment: Schema.Literals(["courier", "pickup"]),
  name: Schema.optional(Schema.String),
  notes: Schema.optional(Schema.String),
  sale: Schema.optional(AgreedSale),
});

export type PlaceChatOrder = typeof PlaceChatOrder.Type;

export const ChatOrderAction = Schema.Struct({ chatId: ChatId, orderId: OrderId });

export type ChatOrderAction = typeof ChatOrderAction.Type;

export const ChangeChatOrderAddress = Schema.Struct({
  ...ChatOrderAction.fields,
  address: Schema.NonEmptyString,
});

export type ChangeChatOrderAddress = typeof ChangeChatOrderAddress.Type;

export const ChatOrder = OrderSummary.mapFields(Struct.omit(["notes"]));

export const ADDRESS_NOTE_SEPARATOR = " · ";

export const withoutAddressNote = (address: string) =>
  address.split(ADDRESS_NOTE_SEPARATOR, 1).join("");

const PHONE_NUMBER = /(?<!\d)(?:976[\s-]?)?[6-9]\d{3}[\s-]?\d{4}(?!\d)/u;

export const mentionsPhone = (text: string) => PHONE_NUMBER.test(text);

export const TellMom = Schema.Struct({
  chatId: ChatId,
  operationId: ChatOperationId,
  text: Schema.NonEmptyString.check(Schema.isMaxLength(2000)),
});

export type TellMom = typeof TellMom.Type;

export class ChatNotFound extends Schema.TaggedError<
  ChatNotFound,
  { readonly brand: unique symbol }
>()("ChatNotFound", { chatId: ChatId }) {}

export class ChatSendTaken extends Schema.TaggedError<
  ChatSendTaken,
  { readonly brand: unique symbol }
>()("ChatSendTaken", { operationId: ChatOperationId, status: ChatSendStatus }) {}

export class ChatSendNotFound extends Schema.TaggedError<
  ChatSendNotFound,
  { readonly brand: unique symbol }
>()("ChatSendNotFound", { operationId: ChatOperationId }) {}

export class MomHasChat extends Schema.TaggedError<MomHasChat, { readonly brand: unique symbol }>()(
  "MomHasChat",
  { chatId: ChatId, until: Schema.Date },
) {}

export class MomNotInChat extends Schema.TaggedError<
  MomNotInChat,
  { readonly brand: unique symbol }
>()("MomNotInChat", { chatId: ChatId }) {}

export class ChatBasketIncomplete extends Schema.TaggedError<
  ChatBasketIncomplete,
  { readonly brand: unique symbol }
>()("ChatBasketIncomplete", {
  missing: Schema.Array(Schema.Literals(["lines", "phone", "address"])),
}) {}

export class ChatSaleRecorded extends Schema.TaggedError<
  ChatSaleRecorded,
  { readonly brand: unique symbol }
>()("ChatSaleRecorded", { number: OrderNumber, placedAt: Schema.Date }) {}

export class ChatOrderChanged extends Schema.TaggedError<
  ChatOrderChanged,
  { readonly brand: unique symbol }
>()("ChatOrderChanged", {
  total: Tugrik,
  short: Schema.Array(Schema.Struct({ productId: ProductId, available: Schema.Int })),
}) {}
