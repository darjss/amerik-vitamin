import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { gzipSync } from "node:zlib";

const root = process.cwd();

const storeClient = join(root, "apps/store/dist/client");

const storeAssets = join(storeClient, "assets");

const storeFonts = join(storeClient, "fonts");

const storeServer = join(root, "apps/store/dist/server/server.js");

const webHeaders = join(root, "apps/web/dist/client/_headers");

const gzipBytes = (filePath: string) => gzipSync(readFileSync(filePath)).byteLength;

const rawBytes = (filePath: string) => statSync(filePath).size;

const STATIC_IMPORT_RE = /(?:\bfrom|\bimport)\s*["']\.\/([^"']+\.js)["']/gu;

const folderFiles = (folder: string, suffix: string) =>
  readdirSync(folder)
    .filter((name) => name.endsWith(suffix))
    .map((name) => join(folder, name));

const totalBytes = (files: ReadonlyArray<string>, size: (file: string) => number) =>
  files.reduce((sum, file) => sum + size(file), 0);

const eagerJsFiles = (entry: string) => {
  const files = new Set([entry]);

  for (const file of files) {
    for (const match of readFileSync(file, "utf8").matchAll(STATIC_IMPORT_RE)) {
      files.add(join(storeAssets, match[1]));
    }
  }

  return [...files];
};

const findAsset = (prefix: string, suffix: string) => {
  const match = folderFiles(storeAssets, suffix).find((file) => basename(file).startsWith(prefix));

  if (!match) {
    throw new Error(`Missing built asset matching ${prefix}*${suffix} in ${storeAssets}`);
  }

  return match;
};

const fonts = [storeFonts, storeAssets]
  .filter((folder) => existsSync(folder))
  .flatMap((folder) => folderFiles(folder, ".woff2"));

const entryCss = findAsset("virtual_solid-ssr-entry-client-", ".css");

const eagerJs = eagerJsFiles(findAsset("virtual_solid-ssr-entry-client-", ".js"));

const logoMark = join(storeClient, "logo-mark.webp");

const heroArt = join(storeClient, "sewn/meadow-tall.avif");

const wideHeroArt = join(storeClient, "sewn/meadow-wide.avif");

const largest = (files: ReadonlyArray<string>) => Math.max(...files.map(rawBytes));

const bankLogos = folderFiles(join(storeClient, "banks"), "");

const artwork = folderFiles(join(storeClient, "sewn"), ".avif").filter(
  (file) => file !== wideHeroArt,
);

const hasStoreServer = existsSync(storeServer);

const checks = [
  { name: "store entry CSS (gz)", actual: gzipBytes(entryCss), limit: 12 * 1024 },
  { name: "store fonts total (raw)", actual: totalBytes(fonts, rawBytes), limit: 33 * 1024 },
  {
    name: `store eager JS (${eagerJs.length} chunks, gz)`,
    actual: totalBytes(eagerJs, gzipBytes),
    limit: 80 * 1024,
  },
  { name: "store logo-mark.webp (raw)", actual: rawBytes(logoMark), limit: 5 * 1024 },
  { name: "store phone hero artwork (raw)", actual: rawBytes(heroArt), limit: 26 * 1024 },
  { name: "store desktop hero artwork (raw)", actual: rawBytes(wideHeroArt), limit: 64 * 1024 },
  { name: "store largest artwork (raw)", actual: largest(artwork), limit: 48 * 1024 },
  { name: "store largest bank logo (raw)", actual: largest(bankLogos), limit: 6 * 1024 },
  ...(hasStoreServer
    ? [{ name: "store server.js (raw)", actual: rawBytes(storeServer), limit: 392 * 1024 }]
    : []),
];

const failures: Array<string> = [];

for (const check of checks) {
  const ok = check.actual <= check.limit;
  const actualKb = (check.actual / 1024).toFixed(2);
  const limitKb = (check.limit / 1024).toFixed(1);
  console.log(`${ok ? "PASS" : "FAIL"} ${check.name}: ${actualKb} KB / ${limitKb} KB`);

  if (!ok) {
    failures.push(`${check.name} exceeded budget (${actualKb} KB > ${limitKb} KB)`);
  }
}

if (!hasStoreServer) {
  failures.push(
    "Missing apps/store/dist/server/server.js: build with ALCHEMY_CLOUDFLARE_VITE_INJECTED=1, as the deploy does",
  );
} else {
  const serverCode = readFileSync(storeServer, "utf8");

  const verifyInlinedCss = (name: string, prefix: string) => {
    const match = new RegExp(`var ${name} = (\\{[\\s\\S]*?\\n\\});`, "u").exec(serverCode);
    const parsed = match ? (JSON.parse(match[1]) as { href?: string; css?: string }) : null;
    const href = parsed?.href ?? "";
    const css = parsed?.css ?? "";
    const ok = href.startsWith(prefix) && href.endsWith(".css") && css.length > 0;

    console.log(
      `${ok ? "PASS" : "FAIL"} store ${name}: href=${JSON.stringify(href)} css=${(css.length / 1024).toFixed(2)} KB`,
    );

    if (!ok) {
      failures.push(
        `store server.js ${name} is empty or invalid (href=${JSON.stringify(href)}, css=${css.length} bytes)`,
      );
    }
  };

  verifyInlinedCss("inlineCss", "/assets/virtual_solid-ssr-entry-client-");
  verifyInlinedCss("homeCss", "/assets/index-");
}

const verifyHeaders = (filePath: string, label: string, requiredLines: ReadonlyArray<string>) => {
  if (!existsSync(filePath)) {
    failures.push(`Missing ${label} at ${filePath}`);

    return;
  }

  const text = readFileSync(filePath, "utf8");

  for (const needle of requiredLines) {
    if (!text.includes(needle)) {
      failures.push(`${label} missing required rule: ${needle}`);
    }
  }
};

verifyHeaders(join(storeClient, "_headers"), "store _headers", [
  "/assets/*",
  "/fonts/*",
  "public, max-age=31536000, immutable",
]);

verifyHeaders(webHeaders, "web _headers", ["/assets/*", "public, max-age=31536000, immutable"]);

if (failures.length > 0) {
  console.error("\nPerformance budget violations:");

  for (const item of failures) {
    console.error(`- ${item}`);
  }

  process.exit(1);
}

console.log("All storefront and web performance budgets passed.");
