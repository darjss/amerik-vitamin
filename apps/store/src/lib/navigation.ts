export const SHOP_LINKS = [
  { href: "/c/vitamin-d", label: "Д3 + К2" },
  { href: "/c/magnesium", label: "Магни" },
  { href: "/c/omega", label: "Омега-3" },
  { href: "/c/vitamin-c", label: "С аминдэм" },
  { href: "/c/b12", label: "B12" },
  { href: "/c/zinc", label: "Цайр" },
  { href: "/c/collagen", label: "Коллаген" },
  { href: "/c/sports", label: "Спорт" },
  { href: "/c/kids", label: "Хүүхдэд" },
  { href: "/c/all", label: "Бүх бараа" },
] as const;

export const ALL_BRANDS_HREF = "/b/all";

export const BRAND_LINKS = [
  { href: "/b/naturebell", label: "NatureBell" },
  { href: "/b/nutricost", label: "Nutricost" },
  { href: "/b/nordic-naturals", label: "Nordic Naturals" },
  { href: "/b/micro-ingredients", label: "Micro Ingredients" },
  { href: "/b/now", label: "NOW" },
  { href: ALL_BRANDS_HREF, label: "Бүх брэнд" },
] as const;

export const BRAND_LABELS = new Map([
  ["/b/naturebell", "/brands/naturebell-label.webp"],
  ["/b/nutricost", "/brands/nutricost-label.webp"],
  ["/b/micro-ingredients", "/brands/micro-ingredients-label.webp"],
  ["/b/double-wood", "/brands/double-wood-label.webp"],
  ["/b/doctor-s-best", "/brands/doctors-best-label.webp"],
  ["/b/wholesome-story", "/brands/wholesome-story-label.webp"],
  ["/b/nordic-naturals", "/brands/nordic-naturals-label.webp"],
  ["/b/now", "/brands/now-label.webp"],
]);

export const HELP_LINKS = [
  { href: "/order-tracking", label: "Захиалга хянах" },
  { href: "/shipping", label: "Хүргэлт" },
  { href: "/returns-refunds", label: "Буцаалт" },
  { href: "/faq", label: "Түгээмэл асуулт" },
  { href: "/contact", label: "Холбоо барих" },
] as const;

export const KIND_LINKS = [
  { href: "/c/magnesium", label: "Магни", art: "p2", width: 132, height: 122 },
  { href: "/c/omega", label: "Омега-3", art: "p1", width: 132, height: 83 },
  { href: "/c/vitamin-d", label: "Д3 + К2", art: "p3", width: 132, height: 122 },
  { href: "/c/vitamin-c", label: "С аминдэм", art: "p4", width: 132, height: 129 },
  { href: "/c/sports", label: "Спорт", art: "p5", width: 132, height: 188 },
] as const;

const ALL_KIND = {
  href: "/c/all",
  label: "Бүх бараа",
  art: "s6",
  width: 300,
  height: 214,
} as const;

export type PocketArt = { readonly name: string; readonly width: number; readonly height: number };

export const POCKET_ART: ReadonlyMap<string, PocketArt> = new Map(
  [...KIND_LINKS, ALL_KIND].map(({ href, art, width, height }) => [
    href,
    { name: art, width, height },
  ]),
);

export const PAY_LOGOS = [
  { src: "/banks/khaan.webp", name: "Хаан банк" },
  { src: "/banks/tdb.webp", name: "TDB" },
  { src: "/banks/toki.webp", name: "Toki" },
  { src: "/banks/socialpay.webp", name: "SocialPay" },
  { src: "/banks/xac.webp", name: "Хас банк" },
  { src: "/banks/mbank.webp", name: "M bank" },
  { src: "/banks/monpay.webp", name: "MonPay" },
] as const;
