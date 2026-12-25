import { BotApi } from "@amerik/contracts";
import * as Context from "effect/Context";
import * as Layer from "effect/Layer";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as RpcClient from "effect/rpc/RpcClient";
import type { RpcClientError } from "effect/rpc/RpcClientError";
import * as RpcSerialization from "effect/rpc/RpcSerialization";

import type { BotEnv } from "../infra/worker";

const API_TIMEOUT_MS = 10_000;

export class Shop extends Context.Service<
  Shop,
  RpcClient.FromGroup<typeof BotApi, RpcClientError>
>()("amerik/bot/Shop") {}

export const shopLayer = (env: BotEnv) => {
  const bindingFetch: typeof globalThis.fetch = (input, init) => {
    const deadline = AbortSignal.timeout(API_TIMEOUT_MS);

    return env.API.fetch(input, {
      ...init,
      signal: init?.signal ? AbortSignal.any([init.signal, deadline]) : deadline,
    });
  };

  return Layer.effect(Shop, RpcClient.make(BotApi)).pipe(
    Layer.provide(
      RpcClient.layerProtocolHttp({
        url: "http://api/rpc",
        transformClient: HttpClient.mapRequest(
          HttpClientRequest.setHeader("x-service-token", env.MESSENGER_BOT_API_TOKEN),
        ),
      }),
    ),
    Layer.provide([RpcSerialization.layerSchemaBinary(), Layer.fresh(FetchHttpClient.layer)]),
    Layer.provide(Layer.succeed(FetchHttpClient.Fetch, bindingFetch)),
  );
};
