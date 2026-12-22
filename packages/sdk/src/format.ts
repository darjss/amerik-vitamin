import { transformProps } from "@unpic/core";

export const IMAGE_HOST = "img.amerikvitamin.mn";

const zone = "Asia/Ulaanbaatar";

export const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: zone,
  hour: "2-digit",
  minute: "2-digit",
});

export const thousands = (amount: number) => Math.round(amount).toLocaleString("en-US");

export const money = (amount: number) => `${thousands(amount)}₮`;

const imageOrigin = `https://${IMAGE_HOST}/`;

const CF_IMAGE_OPTIONS = {
  cloudflare: { domain: IMAGE_HOST },
} as const;

const CF_IMAGE_OPERATIONS = {
  cloudflare: {
    fit: "scale-down",
    quality: 78,
    format: "auto",
    metadata: "none",
  },
} as const;

export type ResponsiveImageInput = {
  readonly src: string;
  readonly width: number;
  readonly height?: number;
  readonly sizes?: string;
  readonly breakpoints?: ReadonlyArray<number>;
  readonly priority?: boolean;
  readonly eager?: boolean;
};

export type ResponsiveImageAttrs = {
  readonly src: string;
  readonly srcset: string | undefined;
  readonly sizes: string | undefined;
  readonly width: number;
  readonly height: number;
  readonly loading: "eager" | "lazy";
  readonly decoding: "async" | "sync";
  readonly fetchpriority: "high" | undefined;
};

const defaultBreakpoints = (width: number) => {
  const half = Math.max(120, Math.round(width / 2));
  const double = Math.min(1200, width * 2);

  return [...new Set([half, width, double])].sort((left, right) => left - right);
};

const ensureImageHost = (candidate: string) =>
  candidate.startsWith("/cdn-cgi/image/") ? `https://${IMAGE_HOST}${candidate}` : candidate;

const ensureSrcsetHost = (srcset: string) =>
  srcset.replaceAll(/(^|,\s*)(\/cdn-cgi\/image\/)/gu, `$1https://${IMAGE_HOST}$2`);

export const responsiveImageProps = (input: ResponsiveImageInput): ResponsiveImageAttrs => {
  const height = input.height ?? input.width;
  const priority = input.priority ?? false;
  const eager = input.eager ?? false;
  const loading: "eager" | "lazy" = priority || eager ? "eager" : "lazy";
  const fetchpriority: "high" | undefined = priority ? "high" : undefined;

  return input.src.startsWith(imageOrigin)
    ? (() => {
        const transformed = transformProps({
          src: input.src.slice(imageOrigin.length),
          cdn: "cloudflare",
          options: CF_IMAGE_OPTIONS,
          operations: CF_IMAGE_OPERATIONS,
          width: input.width,
          height,
          layout: "constrained",
          breakpoints: [...(input.breakpoints ?? defaultBreakpoints(input.width))],
          sizes: input.sizes,
          priority,
        });

        return {
          src: transformed.src ? ensureImageHost(String(transformed.src)) : input.src,
          srcset: transformed.srcset ? ensureSrcsetHost(String(transformed.srcset)) : undefined,
          sizes: transformed.sizes ? String(transformed.sizes) : input.sizes,
          width: input.width,
          height,
          loading,
          decoding: "async",
          fetchpriority,
        };
      })()
    : {
        src: input.src,
        srcset: undefined,
        sizes: input.sizes,
        width: input.width,
        height,
        loading,
        decoding: "async",
        fetchpriority,
      };
};

export const imageUrl = (url: string, width: number) =>
  responsiveImageProps({ src: url, width, breakpoints: [width] }).src;

export const imageSrcset = (url: string, width: number) =>
  responsiveImageProps({
    src: url,
    width,
    breakpoints: [width, Math.min(1200, width * 2)],
  }).srcset;

export const devImageFallback = (url: string) =>
  url.startsWith(imageOrigin) ? `/img/${url.slice(imageOrigin.length)}` : url;

export const phone = (digitsValue: string) => digitsValue.replace(/^(\d{4})(\d{4})$/u, "$1 $2");

export const digits = (text: string) => text.replaceAll(/\D/gu, "");

export const matches = (product: { brand: string; name: string; nameMn: string }, query: string) =>
  `${product.brand} ${product.name} ${product.nameMn}`
    .toLowerCase()
    .includes(query.trim().toLowerCase());

export const dayRange = (from: string, to: string) => {
  const short = (isoDay: string) => {
    const [, month, dayOfMonth] = isoDay.split("-").map(Number);

    return `${month}/${dayOfMonth}`;
  };

  return from === to ? short(from) : `${short(from)}–${short(to)}`;
};

export const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;
