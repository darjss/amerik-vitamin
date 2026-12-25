import { parseArgs } from "node:util";

export const BETA_ORIGIN = "https://beta.amerikvitamin.mn/";

export const PDP_READY = `location.pathname.startsWith('/p/') && Boolean(document.querySelector('[data-photo="gallery"]'))`;

export const DEFAULT_TARGETS = [
  "beta-home|beta|home|https://beta.amerikvitamin.mn/",
  "old-home|old|home|https://amerikvitamin.mn/",
  "beta-pdp|beta|pdp|https://beta.amerikvitamin.mn/p/micro-ingredients-triple-magnesium-complex-400-mg-300-capsules",
  "old-pdp|old|pdp|https://amerikvitamin.mn/products/micro-ingredients-triple-magnesium-complex-400-mg-300-capsules-7055",
  "beta-cat|beta|cat|https://beta.amerikvitamin.mn/c/minerals",
  "old-cat|old|cat|https://amerikvitamin.mn/products/category/magni-ba-erdes/",
].map((row) => {
  const [id, site, route, url] = row.split("|");

  return { id, site, route, url };
});

export const PROFILES = {
  "mobile-4g": {
    id: "mobile-4g",
    label: "Mobile 4x CPU + Slow 4G",
    width: 390,
    height: 844,
    dpr: 3,
    mobile: true,
    cpuThrottle: 4,
    network: {
      offline: false,
      latency: 150,
      downloadThroughput: 209715,
      uploadThroughput: 98304,
      connectionType: "cellular4g",
    },
  },
  desktop: {
    id: "desktop",
    label: "Desktop 1440x900 Unthrottled",
    width: 1440,
    height: 900,
    dpr: 1,
    mobile: false,
    cpuThrottle: 1,
    network: null,
  },
};

export const SHOPPER_FLOWS = ["ad", "search", "browse", "menu", "scroll"];

const VALID_MODES = new Set(["cold", "warm", "journey", "shopper", "all", ...SHOPPER_FLOWS]);

export const CHROME_BASE_ARGS =
  "--headless=new --no-sandbox --disable-gpu --disable-dev-shm-usage --disable-background-networking --disable-extensions --disable-sync --metrics-recording-only --no-first-run".split(
    " ",
  );

export const CHROME_PATHS = [
  process.env.CHROME_PATH,
  ..."/usr/bin/google-chrome-stable /usr/bin/google-chrome /usr/bin/chromium /usr/bin/chromium-browser".split(
    " ",
  ),
];

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const now = () => performance.now();

export const round = (v) => (Number.isFinite(v) ? Math.round(v) : null);

export const kb = (bytes) => Number(((bytes ?? 0) / 1024).toFixed(1));

export const fmtMs = (val) => (val === null || val === undefined ? "timeout" : `${val}ms`);

export const fmtOptMs = (val) => (val === null || val === undefined ? "-" : `${val}ms`);

export const fail = (msg) => {
  throw new Error(msg);
};

export const median = (vals) => {
  const s = vals.filter(Number.isFinite).sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);

  return s.length === 0 ? null : s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export const medRound = (trials, fn, fallback = 0) => round(median(trials.map(fn))) ?? fallback;

export const medNullableRound = (trials, fn) => round(median(trials.map(fn)));

export const medFixed = (trials, fn, digits = 1) => {
  const val = median(trials.map(fn));

  return val === null ? null : Number(val.toFixed(digits));
};

export const expandModes = (mode) => {
  if (mode === "all") return new Set(["cold", "warm", "journey", ...SHOPPER_FLOWS]);

  if (mode === "shopper") return new Set(SHOPPER_FLOWS);

  return new Set([mode]);
};

export const readOptions = () => {
  const { values } = parseArgs({
    args: process.argv.slice(2).filter((arg) => arg !== "--"),
    strict: false,
    options: {
      profile: { type: "string", default: "both" },
      mode: { type: "string", default: "all" },
      runs: { type: "string", default: "3" },
      sites: { type: "string", default: "beta,old" },
      ssh: { type: "string" },
      out: { type: "string" },
      chrome: { type: "string" },
      port: { type: "string", default: String(19220 + Math.floor(Math.random() * 500)) },
      json: { type: "boolean", default: false },
    },
  });

  const runs = Number(values.runs);

  if (!VALID_MODES.has(values.mode)) fail(`Invalid --mode: ${values.mode}`);

  if (!Number.isSafeInteger(runs) || runs < 1) fail(`Invalid --runs: ${values.runs}`);

  const sites = new Set(values.sites.split(","));
  const modes = expandModes(values.mode);
  const measuresPages = modes.has("cold") || modes.has("warm");

  if (!sites.has("beta") && !(measuresPages && sites.has("old")))
    fail(`--mode ${values.mode} has nothing to run on --sites ${values.sites}`);

  return { ...values, runs, sites };
};

export const fetchTrace = async () => {
  try {
    const raw = await (await fetch("https://beta.amerikvitamin.mn/cdn-cgi/trace")).text();
    const m = Object.fromEntries(raw.split("\n").map((l) => l.split("=")));

    return { colo: m.colo?.trim() ?? "unknown", loc: m.loc?.trim() ?? "unknown" };
  } catch {
    return { colo: "unknown", loc: "unknown" };
  }
};
