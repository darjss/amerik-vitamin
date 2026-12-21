import type { APIEvent } from "filesystem-routing/api";

const forward = async (event: APIEvent) => {
  const { env } = await import("cloudflare:workers");

  return await env.API.fetch(event.request);
};

export const GET = forward;

export const POST = forward;
