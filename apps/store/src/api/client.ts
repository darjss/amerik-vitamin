import { Api } from "@amerik/contracts";
import * as Context from "effect/Context";
import * as Layer from "effect/Layer";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as RpcClient from "effect/rpc/RpcClient";
import type { RpcClientError } from "effect/rpc/RpcClientError";
import * as RpcSerialization from "effect/rpc/RpcSerialization";

export class ApiClient extends Context.Service<
  ApiClient,
  RpcClient.FromGroup<typeof Api, RpcClientError>
>()("amerik/StoreApiClient") {
  static readonly layer = Layer.effect(ApiClient, RpcClient.make(Api));
}

export const WebLayer = ApiClient.layer.pipe(
  Layer.provide(
    RpcClient.layerProtocolHttp({
      transformClient: HttpClient.mapRequest(HttpClientRequest.setUrl("/rpc")),
      url: "/rpc",
    }).pipe(Layer.provide([RpcSerialization.layerJson, FetchHttpClient.layer])),
  ),
);
