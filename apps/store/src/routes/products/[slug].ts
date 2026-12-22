import type { APIEvent } from "filesystem-routing/api";

import { redirect301, stripLegacyProductId } from "../../lib/seo";

export const GET = (event: APIEvent) => {
  const rawSlug = event.params?.slug ?? "";
  const slug = stripLegacyProductId(rawSlug);

  return redirect301(slug.length > 0 ? `/p/${encodeURIComponent(slug)}` : "/");
};
