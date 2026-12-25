import type { ImageContent } from "@earendil-works/pi-ai";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Result from "effect/Result";

import { BotSettings } from "./settings";

const PHOTO_LIMIT_BYTES = 1_300_000;

const PHOTO_LIMIT = 5;

class PhotoUnreadable extends Data.TaggedError("PhotoUnreadable")<{ readonly cause?: unknown }> {}

const isAllowed = (url: string, hosts: ReadonlyArray<string>) =>
  Result.try(() => new URL(url).hostname).pipe(
    Result.match({
      onFailure: () => false,
      onSuccess: (host) =>
        hosts.some((allowed) =>
          allowed.startsWith(".") ? host.endsWith(allowed) : host === allowed,
        ),
    }),
  );

const download = Effect.fn("photos.download")(function* download(url: string) {
  const { photoHosts } = yield* BotSettings;

  yield* Effect.fail(new PhotoUnreadable({})).pipe(
    Effect.when(Effect.succeed(!isAllowed(url, photoHosts))),
  );

  return yield* Effect.tryPromise({
    try: async (signal) => {
      const response = await fetch(url, { signal });
      const declared = Number(response.headers.get("content-length") ?? "0");

      return response.ok && declared <= PHOTO_LIMIT_BYTES
        ? {
            bytes: Buffer.from(await response.arrayBuffer()),
            mimeType: response.headers.get("content-type") ?? "image/jpeg",
          }
        : undefined;
    },
    catch: (cause) => new PhotoUnreadable({ cause }),
  }).pipe(
    Effect.timeout("8 seconds"),
    Effect.flatMap(Effect.fromNullishOr),
    Effect.filterOrFail(
      ({ bytes }) => bytes.byteLength <= PHOTO_LIMIT_BYTES,
      () => new PhotoUnreadable({}),
    ),
  );
});

export const readPhotos = Effect.fn("photos.read")(function* readPhotos(
  urls: ReadonlyArray<string>,
) {
  const photos = yield* Effect.forEach(
    urls.slice(0, PHOTO_LIMIT),
    (url) =>
      download(url).pipe(
        Effect.tapError((error) => Effect.logWarning("Photo skipped", error)),
        Effect.option,
      ),
    { concurrency: 3 },
  );

  const budget = { left: PHOTO_LIMIT_BYTES };

  return photos.flatMap(
    Option.match({
      onNone: () => [],
      onSome: ({ bytes, mimeType }): Array<ImageContent> => {
        budget.left -= bytes.byteLength;

        return budget.left < 0 ? [] : [{ type: "image", data: bytes.toString("base64"), mimeType }];
      },
    }),
  );
});
