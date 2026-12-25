import type { APIEvent } from "filesystem-routing/api";
import * as Predicate from "effect/Predicate";

const encoder = new TextEncoder();

const privateJson = (status = 200) => ({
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
          ? Response.json({ ok: false, error: "invalid_tags" }, privateJson(400))
          : !Predicate.isObject(cacheContext) || !("purge" in cacheContext)
            ? Response.json(
                { ok: true, purged: false, reason: "cache_unavailable", tags },
                privateJson(),
              )
            : await cacheContext
                .purge({ tags: [...tags] })
                .then((result) =>
                  result.success
                    ? Response.json({ ok: true, purged: true, tags }, privateJson())
                    : Response.json(
                        {
                          ok: true,
                          purged: false,
                          reason: "purge_failed",
                          errors: result.errors,
                          tags,
                        },
                        privateJson(),
                      ),
                )
                .catch((error) => {
                  console.debug("store workers cache purge failed", error);

                  return Response.json(
                    { ok: false, purged: false, reason: "purge_error", tags },
                    privateJson(502),
                  );
                });
      })
    : Response.json({ ok: false, error: "unauthorized" }, privateJson(401));
};
