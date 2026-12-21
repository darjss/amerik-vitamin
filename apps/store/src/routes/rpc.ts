import type { APIEvent } from "filesystem-routing/api";

export const POST = async (event: APIEvent) => {
  const { env } = await import("cloudflare:workers");

  return await env.API.fetch(event.request);
};
