import type { APIEvent } from "filesystem-routing/api";

import { redirect301 } from "../../../../lib/seo";

export const GET = (event: APIEvent) => {
  const slug = (event.params?.slug ?? "").replace(/\/+$/u, "").trim();

  return redirect301(slug.length > 0 ? `/b/${encodeURIComponent(slug)}` : "/");
};
