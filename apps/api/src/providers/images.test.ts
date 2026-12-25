import { RuntimeContext } from "alchemy";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { describe, expect, it } from "vite-plus/test";

import { IMAGE_CACHE_CONTROL } from "../http/edge-cache.ts";
import { authorizePrincipal } from "./auth.ts";
import { Drafts, uploadProductImage } from "./drafts.ts";
import { sha256Hex, storeImage } from "./images.ts";

describe("image storage, magic-byte validation, and upload authorization", () => {
  it("validates magic bytes, deduplicates by SHA-256, sets immutable cacheControl, and restricts uploadProductImage to owners", async () => {
    const writes: Array<{
      readonly key: string;
      readonly contentType: string | undefined;
      readonly cacheControl: string | undefined;
    }> = [];

    const bucket = {
      get: () => Effect.succeed(null),
      put: (
        key: string,
        _bytes: Uint8Array,
        options?: {
          readonly httpMetadata?: {
            readonly contentType?: string;
            readonly cacheControl?: string;
          };
        },
      ) =>
        Effect.sync(() => {
          writes.push({
            key,
            contentType: options?.httpMetadata?.contentType,
            cacheControl: options?.httpMetadata?.cacheControl,
          });
        }),
    };

    const provideRuntime = Effect.provideService(RuntimeContext, {} as never);

    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44,
      0x52,
    ]);

    const jpegBytes = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
    ]);

    const webpBytes = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38,
      0x4c,
    ]);

    const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const fakeJpegBytes = new TextEncoder().encode("not actually a jpeg");

    const emptyExit = await Effect.runPromiseExit(
      storeImage(
        bucket as never,
        "https://img.amerikvitamin.mn",
        "products",
        new Uint8Array(),
      ).pipe(provideRuntime),
    );

    const svgExit = await Effect.runPromiseExit(
      storeImage(bucket as never, "https://img.amerikvitamin.mn", "products", svgBytes).pipe(
        provideRuntime,
      ),
    );

    const fakeExit = await Effect.runPromiseExit(
      storeImage(bucket as never, "https://img.amerikvitamin.mn", "products", fakeJpegBytes).pipe(
        provideRuntime,
      ),
    );

    expect(Exit.isFailure(emptyExit)).toBe(true);
    expect(Exit.isFailure(svgExit)).toBe(true);
    expect(Exit.isFailure(fakeExit)).toBe(true);
    expect(writes.length).toBe(0);

    const pngDigest = await Effect.runPromise(sha256Hex(pngBytes));

    const pngFirst = await Effect.runPromise(
      storeImage(bucket as never, "https://img.amerikvitamin.mn", "products", pngBytes).pipe(
        provideRuntime,
      ),
    );

    const pngSecond = await Effect.runPromise(
      storeImage(bucket as never, "https://img.amerikvitamin.mn", "products", pngBytes).pipe(
        provideRuntime,
      ),
    );

    const jpegStored = await Effect.runPromise(
      storeImage(bucket as never, "https://img.amerikvitamin.mn", "uploads", jpegBytes).pipe(
        provideRuntime,
      ),
    );

    const webpStored = await Effect.runPromise(
      storeImage(bucket as never, "https://img.amerikvitamin.mn", "products", webpBytes).pipe(
        provideRuntime,
      ),
    );

    expect(pngFirst.key).toBe(`products/${pngDigest}.png`);
    expect(pngSecond.key).toBe(pngFirst.key);
    expect(pngFirst.url).toBe(`https://img.amerikvitamin.mn/products/${pngDigest}.png`);
    expect(jpegStored.mime).toBe("image/jpeg");
    expect(webpStored.mime).toBe("image/webp");
    expect(writes).toEqual([
      { key: pngFirst.key, contentType: "image/png", cacheControl: IMAGE_CACHE_CONTROL },
      { key: pngSecond.key, contentType: "image/png", cacheControl: IMAGE_CACHE_CONTROL },
      { key: jpegStored.key, contentType: "image/jpeg", cacheControl: IMAGE_CACHE_CONTROL },
      { key: webpStored.key, contentType: "image/webp", cacheControl: IMAGE_CACHE_CONTROL },
    ]);

    const uploadResult = await Effect.runPromise(
      uploadProductImage(Buffer.from(pngBytes).toString("base64")).pipe(
        Effect.provideService(Drafts, {
          workflow: {
            create: () => Effect.die("unused"),
            get: () => Effect.die("unused"),
          } as never,
          bucket: bucket as never,
          origin: "https://img.amerikvitamin.mn",
        }),
        provideRuntime,
      ),
    );

    expect(uploadResult.url).toBe(pngFirst.url);

    const ownerExit = await Effect.runPromiseExit(
      authorizePrincipal({ email: "owner@amerikvitamin.mn", role: "owner" }, "uploadProductImage"),
    );

    const packerExit = await Effect.runPromiseExit(
      authorizePrincipal(
        { email: "packer@amerikvitamin.mn", role: "packer" },
        "uploadProductImage",
      ),
    );

    expect(Exit.isSuccess(ownerExit)).toBe(true);
    expect(Exit.isFailure(packerExit)).toBe(true);
  });
});
