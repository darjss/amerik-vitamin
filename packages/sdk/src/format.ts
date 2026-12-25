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

export type ResponsiveImageOptions = {
  readonly src: string;
  readonly width: number;
  readonly height?: number;
  readonly breakpoints?: ReadonlyArray<number>;
  readonly sizes?: string;
  readonly priority?: boolean;
  readonly eager?: boolean;
};

export type ResponsiveImageProps = {
  readonly src: string;
  readonly srcset: string | undefined;
  readonly sizes: string | undefined;
  readonly width: number;
  readonly height: number;
  readonly loading: "eager" | "lazy";
  readonly decoding: "async";
  readonly fetchpriority: "high" | undefined;
};

export const responsiveImageProps = ({
  src,
  width,
  height = width,
  breakpoints,
  sizes,
  priority = false,
  eager = false,
}: ResponsiveImageOptions): ResponsiveImageProps => {
  const loading: "eager" | "lazy" = priority || eager ? "eager" : "lazy";
  const fetchpriority: "high" | undefined = priority ? "high" : undefined;

  const isLocal = src.startsWith("/img/");
  const isCdn = src.startsWith(imageOrigin);

  const passthrough: ResponsiveImageProps = {
    src,
    srcset: undefined,
    sizes: undefined,
    width,
    height,
    loading,
    decoding: "async",
    fetchpriority,
  };

  const transformed =
    isLocal || !isCdn
      ? null
      : transformProps({
          src: src.slice(imageOrigin.length),
          width,
          height,
          layout: "constrained",
          cdn: "cloudflare",
          breakpoints: breakpoints ? [...breakpoints] : [width, width * 2],
          options: { cloudflare: { domain: IMAGE_HOST } },
          operations: {
            cloudflare: {
              fit: "scale-down",
              quality: 78,
              format: "auto",
              metadata: "none",
            },
          },
        });

  return transformed === null
    ? passthrough
    : {
        src:
          transformed.src === undefined || transformed.src === null ? src : String(transformed.src),
        srcset:
          transformed.srcset === undefined || transformed.srcset === null
            ? undefined
            : String(transformed.srcset),
        sizes:
          sizes ??
          (transformed.sizes === undefined || transformed.sizes === null
            ? undefined
            : String(transformed.sizes)),
        width,
        height,
        loading,
        decoding: "async",
        fetchpriority,
      };
};

export const imageUrl = (url: string, width: number) =>
  responsiveImageProps({ src: url, width, breakpoints: [width] }).src;

export const imageSrcset = (
  url: string,
  width: number,
  breakpoints: ReadonlyArray<number> = [width, width * 2],
) => responsiveImageProps({ src: url, width, breakpoints }).srcset;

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
