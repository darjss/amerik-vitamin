import { StoreCatalog, StoreProductLookup, StoreProductNotFound } from "@amerik/contracts";
import { ApiClient } from "@amerik/sdk";
import { getRequestEvent } from "@solidjs/web";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import { SchemaBinary } from "effect/encoding";
import type { RpcClientError } from "effect/rpc/RpcClientError";

import { runServerEffect, runServerExit } from "./server-rpc";

class StoreBinaryFetchError extends Data.TaggedError("StoreBinaryFetchError")<{
  readonly status: number;
}> {}

const SCHEMA_BINARY_ACCEPT = "application/vnd.effect.rpc+schema-binary";

const catalogBinaryCodec = SchemaBinary.toCodec(StoreCatalog);

const productBinaryCodec = SchemaBinary.toCodec(StoreProductLookup);

const normalizeBase = (url: string) => url.replace(/\/+$/u, "");

const nonEmptyString = (value: string | undefined): string | undefined =>
  value !== undefined && value.length > 0 ? value : undefined;

const devApiUrl = () => {
  const candidate: unknown = import.meta.env.DEV ? import.meta.env.VITE_API_URL : undefined;

  return Predicate.isString(candidate) && candidate.length > 0 ? candidate : undefined;
};

const loadWorkerEnv = async (): Promise<Cloudflare.Env> => (await import("cloudflare:workers")).env;

const recordApiFetchTiming = (durationMs: number, source: "edge" | "binding" | "rpc") => {
  const event = getRequestEvent();
  const entry = `api-fetch;dur=${durationMs.toFixed(1)};desc=${source}`;
  const current = event?.response.headers.get("Server-Timing");

  const _applied = event
    ? event.response.headers.set("Server-Timing", current ? `${current}, ${entry}` : entry)
    : undefined;
};

const fetchWithAccept = (url: string, fetcher: typeof globalThis.fetch) =>
  fetcher(url, { headers: { accept: SCHEMA_BINARY_ACCEPT } });

const isTerminalStatus = (status: number) => status === 200 || status === 404;

const tryEdgeFetch = async (publicBase: string, path: string): Promise<Response | undefined> =>
  await fetchWithAccept(`${normalizeBase(publicBase)}${path}`, globalThis.fetch).then(
    (response) => (isTerminalStatus(response.status) ? response : undefined),
    (error) => {
      console.warn("Store edge binary fetch failed; falling back to service binding", {
        path,
        error,
      });

      return undefined;
    },
  );

const fetchStoreResponse = async (
  path: string,
): Promise<{ readonly response: Response; readonly source: "edge" | "binding" } | undefined> => {
  const localUrl = devApiUrl();

  return import.meta.env.DEV
    ? localUrl !== undefined
      ? {
          response: await fetchWithAccept(`${normalizeBase(localUrl)}${path}`, globalThis.fetch),
          source: "edge",
        }
      : undefined
    : await loadWorkerEnv().then(async (env) => {
        const publicBase = nonEmptyString(env.API_PUBLIC_URL) ?? nonEmptyString(env.API_URL);

        const edgeResponse =
          publicBase !== undefined ? await tryEdgeFetch(publicBase, path) : undefined;

        return edgeResponse !== undefined
          ? { response: edgeResponse, source: "edge" as const }
          : env.API !== undefined
            ? {
                response: await fetchWithAccept(`http://api${path}`, (input, init) =>
                  env.API !== undefined
                    ? env.API.fetch(input, init)
                    : Promise.reject(new TypeError("API service binding is not configured")),
                ),
                source: "binding" as const,
              }
            : await Promise.reject(new TypeError("API service binding is not configured"));
      });
};

const decodeBinaryResponse = async <A>(
  response: Response,
  codec: Schema.Codec<A, Uint8Array<ArrayBuffer>>,
): Promise<A> => {
  const buffer = await response.arrayBuffer();

  return await Effect.runPromise(Schema.decodeEffect(codec)(new Uint8Array(buffer)));
};

export const fetchStoreCatalog = async (): Promise<StoreCatalog> => {
  const start = performance.now();
  const fetched = await fetchStoreResponse("/store/catalog.bin");

  return fetched === undefined
    ? await runServerEffect(ApiClient.use((api) => api.listStoreCatalog())).then((catalog) => {
        recordApiFetchTiming(performance.now() - start, "rpc");

        return catalog;
      })
    : fetched.response.status === 200
      ? await decodeBinaryResponse(fetched.response, catalogBinaryCodec).then((catalog) => {
          recordApiFetchTiming(performance.now() - start, fetched.source);

          return catalog;
        })
      : await Promise.reject(
          new Error(`Store catalog binary fetch failed with status ${fetched.response.status}`),
        );
};

export const fetchStoreProduct = async (
  slug: string,
): Promise<
  Exit.Exit<StoreProductLookup, StoreProductNotFound | RpcClientError | StoreBinaryFetchError>
> => {
  const start = performance.now();
  const fetched = await fetchStoreResponse(`/store/products/${encodeURIComponent(slug)}.bin`);

  return fetched === undefined
    ? await runServerExit(ApiClient.use((api) => api.getStoreProduct({ slug }))).then((exit) => {
        recordApiFetchTiming(performance.now() - start, "rpc");

        return exit;
      })
    : fetched.response.status === 404
      ? (recordApiFetchTiming(performance.now() - start, fetched.source),
        Exit.fail(new StoreProductNotFound({ slug })))
      : fetched.response.status === 200
        ? await decodeBinaryResponse(fetched.response, productBinaryCodec).then((detail) => {
            recordApiFetchTiming(performance.now() - start, fetched.source);

            return Exit.succeed(detail);
          })
        : (recordApiFetchTiming(performance.now() - start, fetched.source),
          Exit.fail(new StoreBinaryFetchError({ status: fetched.response.status })));
};
