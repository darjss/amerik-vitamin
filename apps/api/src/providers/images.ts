import { InvalidImage } from "@amerik/contracts";
import type * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { Base64 } from "effect/encoding";
import { fileTypeFromBuffer } from "file-type";

import { sha256BytesHex } from "../http/crypto";
import { IMAGE_CACHE_CONTROL } from "../http/edge-cache";

export type ImageBucket = Cloudflare.R2.ReadWriteBucketClient;

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

const ALLOWED_IMAGE_EXT = new Map<string, string>([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["image/avif", "avif"],
  ["image/gif", "gif"],
]);

const stripDataUrlPrefix = (raw: string) => {
  const trimmed = raw.trim();
  const comma = trimmed.indexOf(",");

  return trimmed.startsWith("data:") && comma !== -1 ? trimmed.slice(comma + 1) : trimmed;
};

export const decodeBase64Image = (raw: string): Effect.Effect<Uint8Array, InvalidImage> =>
  Effect.fromResult(Base64.decode(stripDataUrlPrefix(raw))).pipe(
    Effect.mapError(() => new InvalidImage({ reason: "invalid_base64" })),
  );

export const inspectImageBytes = Effect.fn("Images.inspect")(function* inspectImageBytes(
  bytes: Uint8Array,
): Effect.fn.Return<{ readonly contentType: string; readonly ext: string }, InvalidImage> {
  yield* bytes.byteLength === 0
    ? Effect.fail(new InvalidImage({ reason: "empty" }))
    : bytes.byteLength > MAX_IMAGE_BYTES
      ? Effect.fail(new InvalidImage({ reason: "too_large" }))
      : Effect.void;

  const detected = yield* Effect.tryPromise({
    try: () => fileTypeFromBuffer(bytes.subarray(0, Math.min(bytes.byteLength, 4100))),
    catch: () => new InvalidImage({ reason: "unsupported_type" }),
  });

  const ext = detected === undefined ? undefined : ALLOWED_IMAGE_EXT.get(detected.mime);

  return yield* detected !== undefined && ext !== undefined
    ? Effect.succeed({ contentType: detected.mime, ext })
    : Effect.fail(new InvalidImage({ reason: "unsupported_type" }));
});

export const storeImageBytes = Effect.fn("Images.store")(function* storeImageBytes(
  bucket: ImageBucket,
  folder: string,
  bytes: Uint8Array,
) {
  const { contentType, ext } = yield* inspectImageBytes(bytes);
  const hash = yield* sha256BytesHex(bytes);
  const prefix = folder.replace(/^\/+|\/+$/gu, "");
  const key = `${prefix}/${hash}.${ext}`;

  yield* bucket
    .put(key, bytes, {
      httpMetadata: {
        contentType,
        cacheControl: IMAGE_CACHE_CONTROL,
      },
    })
    .pipe(Effect.orDie);

  return { key, contentType };
});

export const storeOptionalImageBytes = (bucket: ImageBucket, folder: string, bytes: Uint8Array) =>
  Effect.option(storeImageBytes(bucket, folder, bytes)).pipe(Effect.map(Option.getOrUndefined));
