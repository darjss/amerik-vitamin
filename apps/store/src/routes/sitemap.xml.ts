import { fetchStoreCatalog } from "../api/store-read";
import { inCollection, shelvesBesideCategories } from "../lib/collections";
import { ALL_BRANDS_HREF } from "../lib/navigation";
import { HIDDEN_INFO_PATHS, PUBLIC_INFO_PATHS, SITE_ORIGIN } from "../lib/seo";

const escapeXml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");

const urlEntry = (path: string) => `  <url><loc>${escapeXml(`${SITE_ORIGIN}${path}`)}</loc></url>`;

export const GET = async () => {
  const catalog = await fetchStoreCatalog();

  const shelves = [
    ...[
      ...catalog.categories.map((category) => category.slug),
      ...shelvesBesideCategories(catalog),
    ].map((slug) => ({
      path: `/c/${encodeURIComponent(slug)}`,
      products: catalog.products.filter((product) => inCollection(product, slug)),
    })),
    ...catalog.brands.map((brand) => ({
      path: `/b/${encodeURIComponent(brand.slug)}`,
      products: catalog.products.filter((product) => product.brandSlug === brand.slug),
    })),
  ].filter((shelf) => shelf.products.length > 0);

  const entries = [
    "/",
    ALL_BRANDS_HREF,
    ...shelves.map((shelf) => shelf.path),
    ...catalog.products.map((product) => `/p/${encodeURIComponent(product.slug)}`),
    ...PUBLIC_INFO_PATHS.filter((path) => !HIDDEN_INFO_PATHS.has(path)),
  ].map(urlEntry);

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries,
    "</urlset>",
    "",
  ].join("\n");

  return new Response(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
      "Cache-Tag": "catalog",
    },
  });
};
