import { StoreApi } from "@amerik/contracts";
import * as Context from "effect/Context";
import * as Layer from "effect/Layer";
import * as Predicate from "effect/Predicate";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as RpcClient from "effect/rpc/RpcClient";
import type { RpcClientError } from "effect/rpc/RpcClientError";
import * as RpcSerialization from "effect/rpc/RpcSerialization";

export class StoreClient extends Context.Service<
  StoreClient,
  RpcClient.FromGroup<typeof StoreApi, RpcClientError>
>()("amerik/StoreClient") {
  static readonly layer = Layer.effect(StoreClient, RpcClient.make(StoreApi));
}

const rewriteToApiUrl = (input: RequestInfo | URL, apiUrl: string): RequestInfo | URL => {
  const base = apiUrl.replace(/\/+$/u, "");

  const target = (raw: string) => {
    const parsed = new URL(raw, "http://api");

    return `${base}${parsed.pathname}${parsed.search}`;
  };

  return input instanceof Request
    ? new Request(target(input.url), input)
    : input instanceof URL
      ? new URL(target(input.toString()))
      : target(input);
};

export const devApiUrl = () => {
  const candidate: unknown = import.meta.env.DEV ? import.meta.env.VITE_API_URL : undefined;

  return Predicate.isString(candidate) && candidate.length > 0 ? candidate : undefined;
};

export const loadWorkerEnv = async (): Promise<Cloudflare.Env> =>
  (await import("cloudflare:workers")).env;

export const fetchApi: typeof globalThis.fetch = async (input, init) => {
  const localDevUrl = devApiUrl();

  const resolved =
    localDevUrl !== undefined
      ? await globalThis.fetch(rewriteToApiUrl(input, localDevUrl), init)
      : await loadWorkerEnv().then(async (env) =>
          env.API !== undefined
            ? await env.API.fetch(input, init)
            : Predicate.isString(env.API_URL) && env.API_URL.length > 0
              ? await globalThis.fetch(rewriteToApiUrl(input, env.API_URL), init)
              : await Promise.reject(new TypeError("API service binding is not configured")),
        );

  return resolved;
};

export const serverLayer = Layer.mergeAll(
  StoreClient.layer.pipe(
    Layer.provide(
      RpcClient.layerProtocolHttp({
        transformClient: HttpClient.mapRequest(HttpClientRequest.setUrl("http://api/rpc")),
        url: "http://api/rpc",
      }).pipe(Layer.provide([RpcSerialization.layerSchemaBinary(), FetchHttpClient.layer])),
    ),
  ),
  Layer.succeed(FetchHttpClient.Fetch, fetchApi),
);
