import type { APIEvent } from "filesystem-routing/api";
import * as Predicate from "effect/Predicate";

type PurgeResponseBody =
  | { readonly ok: true; readonly purged: true; readonly tags: ReadonlyArray<string> }
  | {
      readonly ok: true;
      readonly purged: false;
      readonly reason: "cache_unavailable";
      readonly tags: ReadonlyArray<string>;
    }
  | {
      readonly ok: true;
      readonly purged: false;
      readonly reason: "purge_failed";
      readonly errors: ReadonlyArray<{ readonly code: number; readonly message: string }>;
      readonly tags: ReadonlyArray<string>;
    }
  | {
      readonly ok: false;
      readonly purged: false;
      readonly reason: "purge_error";
      readonly tags: ReadonlyArray<string>;
    }
  | { readonly ok: false; readonly error: "unauthorized" | "invalid_tags" };

const encoder = new TextEncoder();

const jsonResponse = (body: PurgeResponseBody, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, no-store",
    },
  });

const constantTimeEqual = (a: string, b: string) => {
  const bytesA = encoder.encode(a);
  const bytesB = encoder.encode(b);
  const maxLength = Math.max(bytesA.length, bytesB.length);
  let diff = bytesA.length ^ bytesB.length;

  for (let i = 0; i < maxLength; i += 1) {
    diff |= (bytesA[i] ?? 0) ^ (bytesB[i] ?? 0);
  }

  return diff === 0;
};

const readPresentedSecret = (request: Request) => {
  const headerSecret = request.headers.get("x-cache-purge-secret")?.trim() ?? "";
  const authorization = request.headers.get("authorization") ?? "";

  const bearerSecret = authorization.toLowerCase().startsWith("bearer ")
    ? authorization.slice(7).trim()
    : "";

  return headerSecret.length > 0 ? headerSecret : bearerSecret;
};

const extractTags = (raw: string): ReadonlyArray<string> | null => {
  try {
    const parsed: unknown = JSON.parse(raw);

    const rawTags =
      Predicate.isObject(parsed) && Predicate.hasProperty(parsed, "tags") ? parsed.tags : undefined;

    return Array.isArray(rawTags) &&
      rawTags.length > 0 &&
      rawTags.every((tag): tag is string => Predicate.isString(tag) && tag.trim().length > 0)
      ? rawTags.map((tag) => tag.trim())
      : null;
  } catch (error) {
    console.debug("cache purge payload parse failed", error);

    return null;
  }
};

const loadCloudflareWorkers = async () => {
  try {
    return await import("cloudflare:workers");
  } catch (error) {
    console.debug("cloudflare:workers unavailable", error);

    return null;
  }
};

export const POST = async (event: APIEvent) => {
  const workers = await loadCloudflareWorkers();

  const rawConfigured = workers?.env?.STORE_CACHE_PURGE_SECRET;
  const configuredSecret = Predicate.isString(rawConfigured) ? rawConfigured : "";

  const presentedSecret = readPresentedSecret(event.request);

  const authorized =
    configuredSecret.length > 0 &&
    presentedSecret.length > 0 &&
    constantTimeEqual(configuredSecret, presentedSecret);

  return authorized
    ? await event.request.text().then(async (rawBody) => {
        const tags = extractTags(rawBody);
        const cacheContext = workers?.cache;

        return tags === null
          ? jsonResponse({ ok: false, error: "invalid_tags" }, 400)
          : !Predicate.isObject(cacheContext) || !("purge" in cacheContext)
            ? jsonResponse({ ok: true, purged: false, reason: "cache_unavailable", tags }, 200)
            : await cacheContext
                .purge({ tags: [...tags] })
                .then((result) =>
                  result.success
                    ? jsonResponse({ ok: true, purged: true, tags }, 200)
                    : jsonResponse(
                        {
                          ok: true,
                          purged: false,
                          reason: "purge_failed",
                          errors: result.errors,
                          tags,
                        },
                        200,
                      ),
                )
                .catch((error) => {
                  console.debug("store workers cache purge failed", error);

                  return jsonResponse(
                    { ok: false, purged: false, reason: "purge_error", tags },
                    502,
                  );
                });
      })
    : jsonResponse({ ok: false, error: "unauthorized" }, 401);
};
