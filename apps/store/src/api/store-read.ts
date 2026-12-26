import { StoreCatalog, StoreProductLookup, StoreProductNotFound } from "@amerik/contracts";
import { getRequestEvent } from "@solidjs/web";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Cause from "effect/Cause";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import { SchemaBinary } from "effect/encoding";
import type { RpcClientError } from "effect/rpc/RpcClientError";

import { FRAME_CACHE_CONTROL } from "../lib/seo";
import { StoreClient, devApiUrl, loadWorkerEnv } from "./binding";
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

type FetchSource = "edge" | "binding" | "rpc";

const recordApiFetchTiming = (durationMs: number, source: FetchSource) => {
  const event = getRequestEvent();
  const entry = `api-fetch;dur=${durationMs.toFixed(1)};desc=${source}`;
  const current = event?.response.headers.get("Server-Timing");

  const _applied = event
    ? event.response.headers.set("Server-Timing", current ? `${current}, ${entry}` : entry)
    : undefined;
};

const startTiming = () => {
  const start = performance.now();

  return (source: FetchSource) =>
    <A>(answer: A) => {
      recordApiFetchTiming(performance.now() - start, source);

      return answer;
    };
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

const fetchStoreResponse = async (path: string) => {
  const localUrl = devApiUrl();

  return import.meta.env.DEV
    ? localUrl !== undefined
      ? {
          response: await fetchWithAccept(`${normalizeBase(localUrl)}${path}`, globalThis.fetch),
          source: "edge" as const,
        }
      : undefined
    : await loadWorkerEnv().then(async ({ API, API_PUBLIC_URL, API_URL }) => {
        const publicBase = nonEmptyString(API_PUBLIC_URL) ?? nonEmptyString(API_URL);

        const edgeResponse =
          publicBase !== undefined ? await tryEdgeFetch(publicBase, path) : undefined;

        return edgeResponse !== undefined
          ? { response: edgeResponse, source: "edge" as const }
          : API !== undefined
            ? {
                response: await fetchWithAccept(`http://api${path}`, (input, init) =>
                  API.fetch(input, init),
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
  const timed = startTiming();
  const fetched = await fetchStoreResponse("/store/catalog.bin");

  return fetched === undefined
    ? await runServerEffect(StoreClient.use((api) => api.listStoreCatalog())).then(timed("rpc"))
    : fetched.response.status === 200
      ? await decodeBinaryResponse(fetched.response, catalogBinaryCodec).then(timed(fetched.source))
      : await Promise.reject(
          new Error(`Store catalog binary fetch failed with status ${fetched.response.status}`),
        );
};

export const fetchCatalogIfUp = (warning: string, details: { readonly slug?: string } = {}) =>
  fetchStoreCatalog().catch((error) => {
    console.warn(warning, { ...details, error });

    return undefined;
  });

export const cacheFrame = (tags: string) => {
  const headers = getRequestEvent()?.response.headers;

  headers?.set("Cache-Tag", tags);
  headers?.set("Cache-Control", FRAME_CACHE_CONTROL);
};

export const isMissing = Exit.match({
  onFailure: (cause: Cause.Cause<unknown>) =>
    Option.exists(Cause.findErrorOption(cause), Predicate.isTagged("StoreProductNotFound")),
  onSuccess: () => false,
});

export const fetchPageChanges = async (): Promise<ReadonlyMap<string, string>> => {
  const exit = await runServerExit(StoreClient.use((api) => api.listStorePageChanges()));

  const _logged = Exit.isFailure(exit)
    ? console.warn("Sitemap written without lastmod", { cause: Cause.pretty(exit.cause) })
    : undefined;

  return new Map(
    Exit.isSuccess(exit) ? exit.value.map((page) => [page.slug, page.changedAt] as const) : [],
  );
};

export const fetchStoreProduct = async (
  slug: string,
): Promise<
  Exit.Exit<StoreProductLookup, StoreProductNotFound | RpcClientError | StoreBinaryFetchError>
> => {
  const timed = startTiming();
  const fetched = await fetchStoreResponse(`/store/products/${encodeURIComponent(slug)}.bin`);

  return fetched === undefined
    ? await runServerExit(StoreClient.use((api) => api.getStoreProduct({ slug }))).then(
        timed("rpc"),
      )
    : timed(fetched.source)(
        fetched.response.status === 200
          ? Exit.succeed(await decodeBinaryResponse(fetched.response, productBinaryCodec))
          : Exit.fail(
              fetched.response.status === 404
                ? new StoreProductNotFound({ slug })
                : new StoreBinaryFetchError({ status: fetched.response.status }),
            ),
      );
};
