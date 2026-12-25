import { InvalidImage } from "@amerik/contracts";
import type * as Cloudflare from "@alchemy.run/cloudflare";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import { Base64 } from "effect/encoding";
import { fileTypeFromBuffer } from "file-type";

import { IMAGE_CACHE_CONTROL } from "../http/edge-cache";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

const ALLOWED_IMAGE_TYPES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
]);

class ImageInspectionError extends Data.TaggedError("ImageInspectionError")<{
  readonly reason: string;
}> {}

type Bucket = Cloudflare.R2.ReadWriteBucketClient;

const toHex = (buffer: ArrayBuffer) =>
  Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");

export const sha256Hex = (bytes: Uint8Array) =>
  Effect.tryPromise({
    try: () => crypto.subtle.digest("SHA-256", new Uint8Array(bytes)),
    catch: (error) => new ImageInspectionError({ reason: String(error) }),
  }).pipe(Effect.map(toHex), Effect.orDie);

const detectImageType = (bytes: Uint8Array) =>
  Effect.succeed(bytes).pipe(
    Effect.filterOrFail(
      (data) => data.byteLength > 0,
      () => new InvalidImage({ reason: "empty" }),
    ),
    Effect.filterOrFail(
      (data) => data.byteLength <= MAX_IMAGE_BYTES,
      () => new InvalidImage({ reason: "too_large" }),
    ),
    Effect.flatMap((data) =>
      Effect.tryPromise({
        try: () => fileTypeFromBuffer(data.subarray(0, 4100)),
        catch: (error) => new ImageInspectionError({ reason: String(error) }),
      }).pipe(Effect.orDie),
    ),
    Effect.filterOrFail(
      (detected): detected is { readonly ext: string; readonly mime: string } =>
        detected !== undefined && ALLOWED_IMAGE_TYPES.has(detected.mime),
      () => new InvalidImage({ reason: "unsupported_type" }),
    ),
  );

export const storeImage = Effect.fn("storeImage")(function* storeImage(
  bucket: Bucket,
  origin: string,
  folder: string,
  bytes: Uint8Array,
) {
  const detected = yield* detectImageType(bytes);
  const digest = yield* sha256Hex(bytes);
  const key = `${folder}/${digest}.${detected.ext}`;

  yield* bucket
    .put(key, bytes, {
      httpMetadata: {
        contentType: detected.mime,
        cacheControl: IMAGE_CACHE_CONTROL,
      },
    })
    .pipe(Effect.orDie);

  return {
    key,
    url: `${origin}/${key}`,
    mime: detected.mime,
    ext: detected.ext,
  };
});

export const decodeBase64Image = (data: string) =>
  Effect.fromResult(Base64.decode(data)).pipe(
    Effect.mapError(() => new InvalidImage({ reason: "invalid_base64" })),
  );
