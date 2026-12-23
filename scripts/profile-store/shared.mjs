export const IMAGE_HOST = "img.amerikvitamin.mn";

export const ROUTES = {
  home: "/",
  pdp: "/p/micro-ingredients-triple-magnesium-complex-400-mg-300-capsules",
  cat: "/c/minerals",
  checkout: "/checkout",
  faq: "/faq",
};

export const DOWNLOAD_BYTES_PER_SECOND = 209715;

export const PHONE = {
  width: 390,
  height: 844,
  dpr: 3,
  cpu: 4,
  network: {
    offline: false,
    latency: 150,
    downloadThroughput: -1,
    uploadThroughput: 98304,
    connectionType: "cellular4g",
  },
};

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export const kb = (bytes) => Number((bytes / 1024).toFixed(1));

export const median = (values) => {
  const sorted = values.filter(Number.isFinite).toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);

  if (sorted.length === 0) return null;

  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
