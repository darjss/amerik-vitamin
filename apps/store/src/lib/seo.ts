export const SITE_ORIGIN = "https://amerikvitamin.mn";

export const SITE_NAME = "Америк Витамин";

export const SITE_NAME_LATIN = "Amerik Vitamin";

export const STORE_SHARE_IMAGE = "/share/store-1.jpg";

export const HOME_SHARE_IMAGE = "/share/home-1.jpg";

export const PRIVATE_SHARE_TEXT = "АНУ-аас импортлосон витамин, эрдэс бодис.";

export const withoutSiteName = (title: string) =>
  title.replace(/\s+\|\s+Америк Витамин(?=$|\s)/u, "");

export const FACEBOOK_PAGE_URL = "https://www.facebook.com/profile.php?id=100057596651892";

export const INSTAGRAM_URL = "https://www.instagram.com/amerikhunsbaraa/";

export const SUPPORT_EMAIL = "info@amerikvitamin.mn";

export const FRAME_CACHE_CONTROL = "public, max-age=120, s-maxage=604800";

export const REDIRECT_CACHE_CONTROL = "public, max-age=3600, s-maxage=604800";

export const PUBLIC_INFO_PATHS: ReadonlyArray<string> = [
  "/faq",
  "/shipping",
  "/returns-refunds",
  "/order-tracking",
  "/contact",
  "/privacy-policy",
  "/terms-of-service",
];

export const HIDDEN_INFO_PATHS: ReadonlySet<string> = new Set([
  "/returns-refunds",
  "/privacy-policy",
  "/terms-of-service",
]);

export const legacyProductKey = (rawSlug: string) => {
  const slug = decodeURIComponent(rawSlug).replace(/\/+$/u, "").trim();

  return /-(?<id>\d+)$/u.exec(slug)?.groups?.id ?? slug;
};

export const redirectHeaders = (location: string, search: string) => ({
  Location: `${location}${search}`,
  "Cache-Control": search.length > 0 ? "private, no-store" : REDIRECT_CACHE_CONTROL,
  "Cache-Tag": "catalog",
});

export const redirectTo =
  (location: string) =>
  ({ request }: { readonly request: Request }) =>
    new Response(null, {
      status: 301,
      headers: redirectHeaders(location, new URL(request.url).search),
    });

const RENAMED_CATEGORIES = new Map([
  ["ars-us-khums", "skin"],
  ["darkhlaa-demjikh", "immunity"],
  ["eleg-ba-khorguijuulelt", "liver"],
  ["emegteichuudiin-eruul-mend", "women"],
  ["eregteichuudiin-eruul-mend", "all"],
  ["erunkhii-vitamin-ba-nemelt", "vitamins"],
  ["gedes-ba-probiotik", "gut"],
  ["khuukhdiin-eruul-mend", "kids"],
  ["kollagen-ba-ue-much", "joints"],
  ["magni-ba-erdes", "magnesium"],
  ["noir-ba-taivshral", "sleep"],
  ["omega-ba-toson-khuchil", "omega"],
  ["sport-ba-amin-khuchil", "sports"],
  ["tarkhi-ba-medrel", "brain"],
  ["urgamlyn-khand-ba-antioksidant", "herbal"],
  ["vitamin-b-tsogts", "vitamins"],
]);

const RENAMED_BRANDS = new Map([
  ["dorado-nutrition", "dorado"],
  ["double-wood-supplements", "double-wood"],
  ["now-foods", "now"],
  ["now-sports", "now"],
]);

const RENAMED_SHELVES = { b: RENAMED_BRANDS, c: RENAMED_CATEGORIES };

export const redirectOldShelf =
  (kind: "b" | "c") =>
  (event: { readonly request: Request; readonly params?: Record<string, string | undefined> }) => {
    const oldSlug = (event.params?.slug ?? "").replace(/\/+$/u, "").trim();
    const slug = RENAMED_SHELVES[kind].get(oldSlug) ?? oldSlug;

    return redirectTo(slug.length > 0 ? `/${kind}/${encodeURIComponent(slug)}` : "/")(event);
  };

export const HERO_ART = [
  { href: "/sewn/meadow-tall.avif", media: "(max-width: 759.98px)" },
  { href: "/sewn/meadow-wide.avif", media: "(min-width: 760px)" },
] as const;

export const PRODUCT_GALLERY_WIDTH = 640;

export const PRODUCT_GALLERY_BREAKPOINTS = [360, 480, 640] as const;

export const PRODUCT_GALLERY_SIZES = "(max-width: 768px) 92vw, 620px";
