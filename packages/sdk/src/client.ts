import { Api } from "@amerik/contracts";
import { getRequestEvent } from "@solidjs/web";
import * as Context from "effect/Context";
import * as Layer from "effect/Layer";
import * as Predicate from "effect/Predicate";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as RpcClient from "effect/rpc/RpcClient";
import type { RpcClientError } from "effect/rpc/RpcClientError";
import * as RpcSerialization from "effect/rpc/RpcSerialization";

export class ApiClient extends Context.Service<
  ApiClient,
  RpcClient.FromGroup<typeof Api, RpcClientError>
>()("amerik/ApiClient") {
  static readonly layer = Layer.effect(ApiClient, RpcClient.make(Api));
}

const rpcLayer = (url: string) =>
  ApiClient.layer.pipe(
    Layer.provide(
      RpcClient.layerProtocolHttp({
        transformClient: HttpClient.mapRequest(HttpClientRequest.setUrl(url)),
        url,
      }).pipe(Layer.provide([RpcSerialization.layerSchemaBinary(), FetchHttpClient.layer])),
    ),
  );

export const WebLayer = rpcLayer("/rpc");

const workersModule = "cloudflare:workers";

type WorkerEnvWithApi = {
  readonly env: {
    readonly API: {
      readonly fetch: typeof globalThis.fetch;
    };
  };
};

const hasWorkerEnv = (value: unknown): value is WorkerEnvWithApi =>
  Predicate.isObject(value) &&
  "env" in value &&
  Predicate.isObject(value.env) &&
  "API" in value.env;

const bindingFetch: typeof globalThis.fetch = async (input, init) => {
  const workers: unknown = await import(workersModule);

  const env = hasWorkerEnv(workers)
    ? workers.env
    : await Promise.reject(new TypeError("cloudflare:workers did not expose env.API"));

  const headers = new Headers(init?.headers);

  const cookie = getRequestEvent()?.request.headers.get("cookie");

  const _setCookie =
    cookie !== null && cookie !== undefined ? headers.set("cookie", cookie) : undefined;

  return await env.API.fetch(input, { ...init, headers });
};

export const serverLayer = Layer.mergeAll(
  rpcLayer("http://api/rpc"),
  Layer.succeed(FetchHttpClient.Fetch, bindingFetch),
);
