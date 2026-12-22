import { SITE_ORIGIN } from "../lib/seo";

const ROBOTS_BODY = [
  "User-agent: *",
  "Allow: /",
  "Disallow: /checkout",
  "Disallow: /pay/",
  "Disallow: /order/",
  "Disallow: /_internal/",
  "Disallow: /rpc",
  "",
  `Sitemap: ${SITE_ORIGIN}/sitemap.xml`,
  "",
].join("\n");

export const GET = () =>
  new Response(ROBOTS_BODY, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=86400",
    },
  });
