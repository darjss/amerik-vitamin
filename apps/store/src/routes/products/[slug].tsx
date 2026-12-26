import * as Exit from "effect/Exit";
import * as Match from "effect/Match";
import type { APIEvent } from "filesystem-routing/api";

import { fetchStoreProduct, isMissing } from "../../api/store-read";
import { CatalogFrameView } from "../../components/CatalogFrameView";
import { NO_SUCH_SHELF } from "../../lib/collections";
import { legacyProductKey, redirectTo } from "../../lib/seo";

export const GET = async (event: APIEvent) => {
  const key = legacyProductKey(event.params?.slug ?? "");
  const exit = await fetchStoreProduct(key).catch((error) => Exit.die(error));

  return Exit.isSuccess(exit)
    ? redirectTo(
        `/p/${encodeURIComponent(
          Match.valueTags(exit.value, {
            Product: ({ product }) => product.slug,
            Redirect: ({ targetSlug }) => targetSlug,
          }),
        )}`,
      )(event)
    : isMissing(exit)
      ? undefined
      : new Response(null, {
          status: 302,
          headers: {
            Location: `/p/${encodeURIComponent(key)}${new URL(event.request.url).search}`,
            "Cache-Control": "private, no-store",
          },
        });
};

export default function MissingProduct() {
  return <CatalogFrameView activeCategorySlug={NO_SUCH_SHELF} />;
}
