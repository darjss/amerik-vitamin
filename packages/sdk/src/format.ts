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

export const imageUrl = (url: string, width: number) =>
  url.startsWith(imageOrigin)
    ? `${imageOrigin}cdn-cgi/image/width=${width},format=auto,quality=80/${url.slice(imageOrigin.length)}`
    : url;

export const imageSrcset = (url: string, width: number) =>
  [1, 2, 3].map((density) => `${imageUrl(url, width * density)} ${density}x`).join(", ");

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
