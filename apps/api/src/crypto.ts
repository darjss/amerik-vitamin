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
