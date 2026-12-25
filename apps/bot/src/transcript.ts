import type { StoredMessage } from "./deliver";

export const photosOf = ({ attachments }: StoredMessage) =>
  attachments.flatMap(({ type, url }) => (type === "image" && url !== null ? [url] : []));

const MEDIA_LABELS = new Map([
  ["sticker", "[стикер]"],
  ["thumbs_up", "👍"],
  ["image", "[зураг]"],
  ["template", "[карт]"],
  ["video", "[видео]"],
  ["audio", "[дуут мессеж]"],
  ["file", "[файл]"],
  ["share", "[хуваалцсан пост]"],
]);

export const plainText = ({ text, attachments }: StoredMessage) =>
  [text ?? "", ...attachments.map(({ type }) => MEDIA_LABELS.get(type) ?? "")]
    .filter(Boolean)
    .join("\n");
