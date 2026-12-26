import type {
  StoreBrand,
  StoreConfigView,
  StoreProductCard,
  StoreProductDetail,
} from "@amerik/contracts";

import {
  FACEBOOK_PAGE_URL,
  INSTAGRAM_URL,
  SITE_NAME,
  SITE_NAME_LATIN,
  SITE_ORIGIN,
  SUPPORT_EMAIL,
} from "./seo";
import { formatCutoffTime, nameParts, productStockState } from "./store-format";

const SHELF_ENGLISH = new Map([
  ["all", "Vitamins & Supplements"],
  ["adult", "Adult Vitamins"],
  ["daily", "Daily Vitamins"],
  ["vitamins", "Vitamins"],
  ["minerals", "Minerals"],
  ["omega", "Omega-3 Fish Oil"],
  ["amino-acids", "Amino Acids"],
  ["herbal", "Herbal Extracts"],
  ["enzymes", "Enzymes"],
  ["kids", "Kids Vitamins"],
  ["sports", "Sports Nutrition"],
  ["other", "Supplements"],
  ["sleep", "Melatonin, Theanine, Magnesium"],
  ["immunity", "Vitamin D3, Vitamin C, Zinc"],
  ["gut", "Probiotics, Fiber, Enzymes"],
  ["joints", "Glucosamine, Collagen, Turmeric"],
  ["women", "Inositol, DIM, Cranberry"],
  ["energy", "Vitamin B12, CoQ10, Creatine"],
  ["heart", "Omega-3, CoQ10, Nattokinase"],
  ["brain", "Ginkgo, Choline, Magnesium L-Threonate"],
  ["liver", "Milk Thistle, TUDCA, NAC"],
  ["skin", "Collagen, Biotin, Hyaluronic Acid"],
  ["magnesium", "Magnesium Glycinate, Citrate"],
  ["magnesium-glycinate", "Magnesium Glycinate"],
  ["magnesium-citrate", "Magnesium Citrate"],
  ["magnesium-complex", "Magnesium Complex"],
  ["magnesium-taurate", "Magnesium Taurate"],
  ["magnesium-malate", "Magnesium Malate"],
  ["magnesium-l-threonate", "Magnesium L-Threonate"],
  ["vitamin-d", "Vitamin D3 K2"],
  ["vitamin-d-1000", "Vitamin D3"],
  ["vitamin-d-2000", "Vitamin D3"],
  ["vitamin-d-5000", "Vitamin D3"],
  ["vitamin-d-10000", "Vitamin D3"],
  ["vitamin-c", "Vitamin C"],
  ["b12", "Vitamin B12"],
  ["zinc", "Zinc"],
  ["collagen", "Collagen"],
  ["omega-3", "Fish Oil"],
  ["omega-fish", "Fish Oil"],
  ["omega-krill", "Krill Oil"],
  ["kids-immunity", "Kids Vitamin D3"],
  ["kids-omega", "Kids Omega-3"],
]);

const BRAND_SEARCH_NAMES = new Map([["now", "NOW Foods"]]);

const NAMED_PRODUCTS = 3;

const NAMED_BRANDS = 3;

const IMPORTED = "АНУ-аас импортолсон, Монгол даяар хүргэнэ.";

const DOSE =
  /(?: \/)? \d[\d,.]* ?(?:(?:сая|тэрбум|million|billion) )?(?:мг|мкг|г|мл|mg|mcg|g|IU|[A-Z]*FU)(?=[\s,]|$)/gu;

const TITLE_LIMIT = 110;

const NAME_BREAK = /(?<! \p{L}), /u;

const plainName = (product: StoreProductCard) => nameParts(product).name.replaceAll(DOSE, "");

const listText = (names: ReadonlyArray<string>, limit: number) =>
  names.length > limit ? `${names.slice(0, limit).join(", ")} зэрэг` : names.join(", ");

const productsText = (products: ReadonlyArray<StoreProductCard>) =>
  listText(
    [
      ...new Set(
        products
          .values()
          .map(plainName)
          .filter((name) => !name.includes(",")),
      ),
    ],
    NAMED_PRODUCTS,
  );

export const brandsText = (products: ReadonlyArray<StoreProductCard>) =>
  listText(
    [...Map.groupBy(products, (product) => product.brandName)]
      .toSorted(([, a], [, b]) => b.length - a.length)
      .map(([name]) => name),
    NAMED_BRANDS,
  );

const pageText = (page: number) => (page > 1 ? ` · ${page}-р хуудас` : "");

export const homeSeo = (products: ReadonlyArray<StoreProductCard>) => ({
  title: `${SITE_NAME} (${SITE_NAME_LATIN}) — АНУ-ын витамин, нэмэлт тэжээлийн дэлгүүр`,
  description: `${SITE_NAME} (${SITE_NAME_LATIN}) дэлгүүр: ${brandsText(products)} брэндийн ${products.length} бараа. Витамин, эрдэс бодис, омега-3. ${IMPORTED}`,
});

export const shelfSeo = (shelf: {
  readonly slug: string;
  readonly heading: string;
  readonly cap: string;
  readonly line: string | undefined;
  readonly page: number;
  readonly products: ReadonlyArray<StoreProductCard>;
  readonly pageProducts: ReadonlyArray<StoreProductCard>;
}) => {
  const english = SHELF_ENGLISH.get(shelf.slug);
  const name = `${shelf.heading}${shelf.cap}`;

  const contents =
    shelf.page === 1 && shelf.line
      ? shelf.line.replace(/\.$/u, "")
      : productsText(shelf.pageProducts);

  return {
    title: `${name}${english ? ` / ${english} үнэ Монголд` : ""} | ${SITE_NAME}${pageText(shelf.page)}`,
    description:
      shelf.products.length > 0
        ? `${name}${english ? ` (${english})` : ""}: ${contents}. ${brandsText(shelf.products)} брэндийн ${shelf.products.length} бараа. ${IMPORTED}`
        : `${name}: одоогоор бараа алга.`,
  };
};

export const brandSeo = (
  brand: StoreBrand,
  page: number,
  products: ReadonlyArray<StoreProductCard>,
  pageProducts: ReadonlyArray<StoreProductCard>,
) => {
  const name = BRAND_SEARCH_NAMES.get(brand.slug) ?? brand.name;

  return {
    title: `${name} витамин, нэмэлт тэжээл Монголд | ${SITE_NAME}${pageText(page)}`,
    description:
      products.length > 0
        ? `${name} брэндийн ${products.length} бараа: ${productsText(pageProducts)}. ${IMPORTED}`
        : `${name}: одоогоор бараа алга.`,
  };
};

export const productTitle = (product: StoreProductCard) => {
  const { count, variant } = nameParts(product);
  const english = [product.line, product.potency].filter(Boolean).join(" ");
  const plain = plainName(product);
  const mongolian = plain === product.line ? "" : plain;
  const [shortName = ""] = mongolian.split(NAME_BREAK);

  const titles = [
    [mongolian, count, variant],
    [mongolian, variant || count],
    [mongolian, count],
    [shortName, count],
    [count],
    [],
  ]
    .map((parts) => parts.filter(Boolean).join(", "))
    .map((rest) => `${product.brandName} ${english}${rest ? ` — ${rest}` : ""} | ${SITE_NAME}`);

  return titles.find((title) => title.length <= TITLE_LIMIT) ?? titles.at(-1) ?? SITE_NAME;
};

export const structuredData = (nodes: ReadonlyArray<{ readonly "@type": string }>) =>
  JSON.stringify({ "@context": "https://schema.org", "@graph": nodes });

export const breadcrumbNode = (
  links: ReadonlyArray<{ readonly href: string; readonly label: string }>,
) => ({
  "@type": "BreadcrumbList",
  itemListElement: links.map((link, index) => ({
    "@type": "ListItem",
    position: index + 1,
    name: link.label,
    item: `${SITE_ORIGIN}${link.href}`,
  })),
});

export const itemListNode = (
  name: string | undefined,
  products: ReadonlyArray<StoreProductCard>,
) => ({
  "@type": "ItemList",
  name,
  itemListElement: products.slice(0, 24).map((product, index) => ({
    "@type": "ListItem",
    position: index + 1,
    url: `${SITE_ORIGIN}/p/${product.slug}`,
  })),
});

export const SHOP_NODES = [
  {
    "@type": "Organization",
    "@id": `${SITE_ORIGIN}/#organization`,
    name: SITE_NAME,
    alternateName: SITE_NAME_LATIN,
    url: `${SITE_ORIGIN}/`,
    logo: `${SITE_ORIGIN}/logo.png`,
    email: SUPPORT_EMAIL,
    sameAs: [FACEBOOK_PAGE_URL, INSTAGRAM_URL],
  },
  {
    "@type": "WebSite",
    name: SITE_NAME,
    alternateName: SITE_NAME_LATIN,
    url: `${SITE_ORIGIN}/`,
    inLanguage: "mn-MN",
    publisher: { "@id": `${SITE_ORIGIN}/#organization` },
    potentialAction: {
      "@type": "SearchAction",
      target: `${SITE_ORIGIN}/c/all?q={search_term_string}`,
      "query-input": "required name=search_term_string",
    },
  },
];

export const productNode = (product: StoreProductDetail, config: StoreConfigView) => ({
  "@type": "Product",
  name: product.nameMn,
  alternateName: product.name,
  description: product.description ?? undefined,
  sku: product.id,
  gtin: product.gtin ?? undefined,
  category: product.categoryName,
  brand: { "@type": "Brand", name: product.brandName },
  image: product.images,
  offers: {
    "@type": "Offer",
    url: `${SITE_ORIGIN}/p/${product.slug}`,
    priceCurrency: "MNT",
    price: product.price,
    itemCondition: "https://schema.org/NewCondition",
    availability:
      productStockState(product.stock) === "out"
        ? "https://schema.org/OutOfStock"
        : "https://schema.org/InStock",
    seller: { "@type": "Organization", name: SITE_NAME, url: `${SITE_ORIGIN}/` },
    shippingDetails: {
      "@type": "OfferShippingDetails",
      shippingDestination: {
        "@type": "DefinedRegion",
        addressCountry: "MN",
        addressRegion: "Улаанбаатар",
      },
      shippingRate: {
        "@type": "MonetaryAmount",
        value: config.deliveryFee,
        currency: "MNT",
      },
      deliveryTime: {
        "@type": "ShippingDeliveryTime",
        cutoffTime: `${formatCutoffTime(config)}:00+08:00`,
        handlingTime: {
          "@type": "QuantitativeValue",
          minValue: 0,
          maxValue: 1,
          unitCode: "DAY",
        },
      },
    },
    hasMerchantReturnPolicy: {
      "@type": "MerchantReturnPolicy",
      applicableCountry: "MN",
      returnPolicyCategory: "https://schema.org/MerchantReturnNotPermitted",
      merchantReturnLink: `${SITE_ORIGIN}/returns-refunds`,
    },
  },
});
