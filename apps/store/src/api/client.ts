import { Api } from "@amerik/contracts";
import * as Context from "effect/Context";
import * as Layer from "effect/Layer";
import * as RpcClient from "effect/rpc/RpcClient";
import type { RpcClientError } from "effect/rpc/RpcClientError";

export class ApiClient extends Context.Service<
  ApiClient,
  RpcClient.FromGroup<typeof Api, RpcClientError>
>()("amerik/StoreApiClient") {
  static readonly layer = Layer.effect(ApiClient, RpcClient.make(Api));
}
