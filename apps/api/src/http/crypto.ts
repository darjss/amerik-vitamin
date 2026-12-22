import * as Effect from "effect/Effect";
import * as Base64Url from "effect/encoding/Base64Url";
import * as Hex from "effect/encoding/Hex";
import * as Result from "effect/Result";

const encoder = new TextEncoder();

const hmacKey = (secret: string, usage: "verify" | "sign") =>
  crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    usage,
  ]);

export const sha256Hex = (input: string) =>
  Effect.promise(async () =>
    Hex.encode(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(input)))),
  );

export const sha256BytesHex = (bytes: Uint8Array) =>
  Effect.promise(async () => {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);

    return Hex.encode(new Uint8Array(await crypto.subtle.digest("SHA-256", copy.buffer)));
  });

export const signHmacSha256 = (secret: string, message: string) =>
  Effect.promise(
    async () =>
      new Uint8Array(
        await crypto.subtle.sign("HMAC", await hmacKey(secret, "sign"), encoder.encode(message)),
      ),
  );

export const verifyHmacSha256 = (
  secret: string,
  message: string,
  signature: string,
  encoding: "hex" | "base64url",
) => {
  const decoded = encoding === "hex" ? Hex.decode(signature) : Base64Url.decode(signature);

  return Result.match(decoded, {
    onFailure: () => Effect.succeed(false),
    onSuccess: (bytes) =>
      bytes.length === 32 &&
      secret.length > 0 &&
      (encoding === "hex" || Base64Url.encode(bytes) === signature)
        ? Effect.promise(async () =>
            crypto.subtle.verify(
              "HMAC",
              await hmacKey(secret, "verify"),
              new Uint8Array(bytes),
              encoder.encode(message),
            ),
          )
        : Effect.succeed(false),
  });
};

export const randomCode = Effect.sync(() =>
  Base64Url.encode(crypto.getRandomValues(new Uint8Array(18))),
);

export const constantTimeEqual = (expected: string, provided: string) =>
  Effect.promise(async () => {
    const key = await crypto.subtle.importKey(
      "raw",
      crypto.getRandomValues(new Uint8Array(32)),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );

    const [expectedMac, providedMac] = await Promise.all([
      crypto.subtle.sign("HMAC", key, encoder.encode(expected)),
      crypto.subtle.sign("HMAC", key, encoder.encode(provided)),
    ]);

    const a = new Uint8Array(expectedMac);
    const b = new Uint8Array(providedMac);
    let diff = a.length ^ b.length;

    for (let i = 0; i < a.length; i += 1) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);

    return diff === 0;
  });
