import { transform } from "unpic/providers/cloudflare";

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
  domain: IMAGE_HOST,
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

const cfTransform = (path: string, width: number, height: number) =>
  ensureImageHost(
    transform(
      path,
      {
        fit: "scale-down",
        quality: 78,
        metadata: "none",
        width,
        height,
        format: "auto",
      },
      CF_IMAGE_OPTIONS,
    ),
  );

export const responsiveImageProps = (input: ResponsiveImageInput): ResponsiveImageAttrs => {
  const height = input.height ?? input.width;
  const priority = input.priority ?? false;
  const eager = input.eager ?? false;
  const loading: "eager" | "lazy" = priority || eager ? "eager" : "lazy";
  const fetchpriority: "high" | undefined = priority ? "high" : undefined;

  return input.src.startsWith(imageOrigin)
    ? (() => {
        const path = input.src.slice(imageOrigin.length);
        const breakpoints = input.breakpoints ?? defaultBreakpoints(input.width);
        const ratio = height / input.width;

        const srcset = breakpoints
          .map((bp) => `${cfTransform(path, bp, Math.round(bp * ratio))} ${bp}w`)
          .join(",\n");

        return {
          src: cfTransform(path, input.width, height),
          srcset: srcset.length > 0 ? srcset : undefined,
          sizes: input.sizes ?? `(min-width: ${input.width}px) ${input.width}px, 100vw`,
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
