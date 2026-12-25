import { transform } from "unpic/providers/cloudflare";

export const IMAGE_HOST = "img.amerikvitamin.mn";

export const thousands = (amount: number) =>
  String(Math.round(amount)).replaceAll(/\B(?=(?:\d{3})+$)/gu, ",");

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

  const attrs: ResponsiveImageAttrs = {
    src: input.src,
    srcset: undefined,
    sizes: input.sizes,
    width: input.width,
    height,
    loading: priority || (input.eager ?? false) ? "eager" : "lazy",
    decoding: "async",
    fetchpriority: priority ? "high" : undefined,
  };

  const path = input.src.slice(imageOrigin.length);
  const ratio = height / input.width;

  return input.src.startsWith(imageOrigin)
    ? {
        ...attrs,
        src: cfTransform(path, input.width, height),
        srcset:
          (input.breakpoints ?? defaultBreakpoints(input.width))
            .map((bp) => `${cfTransform(path, bp, Math.round(bp * ratio))} ${bp}w`)
            .join(",\n") || undefined,
        sizes: input.sizes ?? `(min-width: ${input.width}px) ${input.width}px, 100vw`,
      }
    : attrs;
};

export const imageUrl = (url: string, width: number) =>
  responsiveImageProps({ src: url, width, breakpoints: [width] }).src;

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
