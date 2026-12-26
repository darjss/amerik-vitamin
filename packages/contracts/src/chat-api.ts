import * as Schema from "effect/Schema";
import * as Rpc from "effect/rpc/Rpc";
import * as RpcGroup from "effect/rpc/RpcGroup";

import { Authenticated } from "./auth.ts";
import {
  ChangeChatOrderAddress,
  ChatAction,
  ChatBasketIncomplete,
  ChatMessage,
  ChatNotFound,
  ChatOrder,
  ChatOrderAction,
  ChatOrderChanged,
  ChatSaleRecorded,
  ChatSendNotFound,
  ChatSendTaken,
  ChatView,
  ListChatMessages,
  ListUnansweredMessages,
  MomHasChat,
  MomNotInChat,
  PlaceChatOrder,
  RecordChatMessage,
  RecordedChatMessage,
  ReserveChatSend,
  SaveChatBasket,
  SettleChatSend,
  TellMom,
  UnansweredMessage,
} from "./chat.ts";
import { ChatMessageId, OrderId, OrderNumber, ProductId } from "./ids.ts";
import { InvalidOrder, OrderNotFound, WrongOrderStatus } from "./order.ts";
import { PaymentLinkView } from "./payment.ts";
import { ProductDetail, ProductUnavailable, ShelfProduct } from "./product.ts";
import { StoreApi } from "./store-api.ts";

export const ChatApi = RpcGroup.make(
  Rpc.make("recordChatMessage", { payload: RecordChatMessage, success: RecordedChatMessage }),
  Rpc.make("getChat", { payload: ChatAction, success: ChatView, error: ChatNotFound }),
  Rpc.make("reserveChatSend", {
    payload: ReserveChatSend,
    success: Schema.Struct({ messageId: ChatMessageId }),
    error: Schema.Union([ChatNotFound, ChatSendTaken, MomHasChat]),
  }),
  Rpc.make("settleChatSend", {
    payload: SettleChatSend,
    error: Schema.Union([ChatNotFound, ChatSendNotFound]),
  }),
  Rpc.make("listUnansweredMessages", {
    payload: ListUnansweredMessages,
    success: Schema.Array(UnansweredMessage),
  }),
  Rpc.make("listChatMessages", { payload: ListChatMessages, success: Schema.Array(ChatMessage) }),
  Rpc.make("saveChatBasket", { payload: SaveChatBasket, error: ChatNotFound }),
  Rpc.make("placeChatOrder", {
    payload: PlaceChatOrder,
    success: Schema.Struct({ orderId: OrderId, number: OrderNumber, total: Schema.Int }),
    error: Schema.Union([
      ChatNotFound,
      ChatBasketIncomplete,
      ChatOrderChanged,
      InvalidOrder,
      MomNotInChat,
      ChatSaleRecorded,
    ]),
  }),
  Rpc.make("listChatOrders", { payload: ChatAction, success: Schema.Array(ChatOrder) }),
  Rpc.make("createChatPaymentLink", {
    payload: ChatOrderAction,
    success: PaymentLinkView,
    error: OrderNotFound,
  }),
  Rpc.make("changeChatOrderAddress", {
    payload: ChangeChatOrderAddress,
    error: Schema.Union([OrderNotFound, WrongOrderStatus, InvalidOrder]),
  }),
  Rpc.make("cancelChatOrder", {
    payload: ChatOrderAction,
    error: Schema.Union([OrderNotFound, WrongOrderStatus]),
  }),
  Rpc.make("tellMom", { payload: TellMom, error: ChatNotFound }),
).middleware(Authenticated);

export const getProduct = Rpc.make("getProduct", {
  payload: { productId: ProductId },
  success: ProductDetail,
  error: ProductUnavailable,
});

export const listProducts = Rpc.make("listProducts", { success: Schema.Array(ShelfProduct) });

export const BotApi = StoreApi.merge(
  ChatApi,
  RpcGroup.make(getProduct, listProducts).middleware(Authenticated),
);
