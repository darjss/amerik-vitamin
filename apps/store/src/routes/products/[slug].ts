import type { APIEvent } from "filesystem-routing/api";

import { legacyProductKey, redirect301 } from "../../lib/seo";

export const GET = (event: APIEvent) => {
  const key = legacyProductKey(event.params?.slug ?? "");

  return redirect301(key.length > 0 ? `/p/${encodeURIComponent(key)}` : "/");
};
