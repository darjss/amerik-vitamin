import * as Layer from "effect/Layer";
import * as Predicate from "effect/Predicate";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as RpcClient from "effect/rpc/RpcClient";
import * as RpcSerialization from "effect/rpc/RpcSerialization";

import { ApiClient } from "./client";

const workersModule = "cloudflare:workers";

const hasWorkerEnv = (value: unknown): value is { env: Cloudflare.Env } =>
  Predicate.isObject(value) && "env" in value;

const bindingFetch: typeof globalThis.fetch = async (input, init) => {
  const workers: unknown = await import(workersModule);

  const env = hasWorkerEnv(workers)
    ? workers.env
    : await Promise.reject(new TypeError("cloudflare:workers did not expose env"));

  return await env.API.fetch(input, init);
};

export const serverLayer = Layer.mergeAll(
  ApiClient.layer.pipe(
    Layer.provide(
      RpcClient.layerProtocolHttp({
        transformClient: HttpClient.mapRequest(HttpClientRequest.setUrl("http://api/rpc")),
        url: "http://api/rpc",
      }).pipe(Layer.provide([RpcSerialization.layerJson, FetchHttpClient.layer])),
    ),
  ),
  Layer.succeed(FetchHttpClient.Fetch, bindingFetch),
);
