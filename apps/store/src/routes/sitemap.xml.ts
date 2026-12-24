import { fetchStoreCatalog } from "../api/store-read";
import { shelvesBesideCategories } from "../lib/collections";
import { ALL_BRANDS_HREF } from "../lib/navigation";
import { PUBLIC_INFO_PATHS, SITE_ORIGIN } from "../lib/seo";

const escapeXml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");

const urlEntry = (path: string, priority: string) =>
  `  <url><loc>${escapeXml(`${SITE_ORIGIN}${path}`)}</loc><priority>${priority}</priority></url>`;

export const GET = async () => {
  const catalog = await fetchStoreCatalog();

  const entries = [
    urlEntry("/", "1.0"),
    ...[
      ...catalog.categories.map((category) => category.slug),
      ...shelvesBesideCategories(catalog),
    ].map((slug) => urlEntry(`/c/${encodeURIComponent(slug)}`, "0.8")),
    urlEntry(ALL_BRANDS_HREF, "0.7"),
    ...catalog.brands.map((brand) => urlEntry(`/b/${encodeURIComponent(brand.slug)}`, "0.7")),
    ...catalog.products.map((product) => urlEntry(`/p/${encodeURIComponent(product.slug)}`, "0.9")),
    ...PUBLIC_INFO_PATHS.map((path) => urlEntry(path, "0.4")),
  ];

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
