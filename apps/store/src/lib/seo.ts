export const SITE_ORIGIN = "https://amerikvitamin.mn";

export const SITE_NAME = "Amerik Vitamin";

export const STORE_SHARE_IMAGE = "/share/store-1.jpg";

export const HOME_SHARE_IMAGE = "/share/home-1.jpg";

export const PRIVATE_SHARE_TEXT = "АНУ-аас импортлосон витамин, эрдэс бодис.";

export const withoutSiteName = (title: string) =>
  title.replace(/\s+[—|]\s+Amerik Vitamin(?=$|\s)/u, "");

export const FACEBOOK_PAGE_URL = "https://www.facebook.com/profile.php?id=100057596651892";

export const INSTAGRAM_URL = "https://www.instagram.com/amerikhunsbaraa/";

export const SUPPORT_EMAIL = "info@amerikvitamin.mn";

export const FRAME_CACHE_CONTROL = "public, max-age=120, s-maxage=604800";

export const REDIRECT_CACHE_CONTROL = "public, max-age=3600, s-maxage=604800";

const POLICY_LINKS = [
  { href: "/faq", label: "Түгээмэл асуулт" },
  { href: "/shipping", label: "Хүргэлт" },
  { href: "/returns-refunds", label: "Буцаалт" },
  { href: "/order-tracking", label: "Захиалга хянах" },
  { href: "/contact", label: "Холбоо барих" },
  { href: "/privacy-policy", label: "Нууцлал" },
  { href: "/terms-of-service", label: "Үйлчилгээний нөхцөл" },
] as const;

export const PUBLIC_INFO_PATHS: ReadonlyArray<string> = POLICY_LINKS.map((link) => link.href);

export const absoluteUrl = (path: string) =>
  path.startsWith("http://") || path.startsWith("https://")
    ? path
    : `${SITE_ORIGIN}${path.startsWith("/") ? path : `/${path}`}`;

export const stripLegacyProductId = (rawSlug: string) =>
  decodeURIComponent(rawSlug).replace(/\/+$/u, "").replace(/-\d+$/u, "").trim();

export const redirect301 = (location: string) =>
  new Response(null, {
    status: 301,
    headers: {
      Location: location,
      "Cache-Control": REDIRECT_CACHE_CONTROL,
    },
  });

export const HERO_ART = [
  { href: "/sewn/meadow-tall.avif", media: "(max-width: 759.98px)" },
  { href: "/sewn/meadow-wide.avif", media: "(min-width: 760px)" },
] as const;
