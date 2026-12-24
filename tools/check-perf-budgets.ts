import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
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
  const match = readdirSync(storeAssets).find(
    (name) => name.startsWith(prefix) && name.endsWith(suffix),
  );

  if (!match) {
    throw new Error(`Missing built asset matching ${prefix}*${suffix} in ${storeAssets}`);
  }

  return join(storeAssets, match);
};

const sumFontBytes = () => {
  const fromFonts = existsSync(storeFonts)
    ? readdirSync(storeFonts)
        .filter((name) => name.endsWith(".woff2"))
        .reduce((sum, name) => sum + rawBytes(join(storeFonts, name)), 0)
    : 0;

  const fromAssets = readdirSync(storeAssets)
    .filter((name) => name.endsWith(".woff2"))
    .reduce((sum, name) => sum + rawBytes(join(storeAssets, name)), 0);

  return fromFonts + fromAssets;
};

type BudgetCheck = {
  readonly name: string;
  readonly actual: number;
  readonly limit: number;
};

const entryCss = findAsset("virtual_solid-ssr-entry-client-", ".css");

const eagerJs = eagerJsFiles(findAsset("virtual_solid-ssr-entry-client-", ".js"));

const formatJs = findAsset("format-", ".js");

const logoMark = join(storeClient, "logo-mark.webp");

const heroArt = join(storeClient, "sewn/meadow-tall.avif");

const wideHeroArt = join(storeClient, "sewn/meadow-wide.avif");

const folderFiles = (folder: string, suffix: string) =>
  readdirSync(join(storeClient, folder))
    .filter((name) => name.endsWith(suffix))
    .map((name) => join(storeClient, folder, name));

const largest = (files: ReadonlyArray<string>) => Math.max(...files.map(rawBytes));

const bankLogos = folderFiles("banks", "");

const artwork = folderFiles("sewn", ".avif").filter((file) => file !== wideHeroArt);

const hasStoreServer = existsSync(storeServer);

const checks: ReadonlyArray<BudgetCheck> = [
  { name: "store entry CSS (gz)", actual: gzipBytes(entryCss), limit: 13 * 1024 },
  { name: "store fonts total (raw)", actual: sumFontBytes(), limit: 50 * 1024 },
  {
    name: `store eager JS (${eagerJs.length} chunks, gz)`,
    actual: eagerJs.reduce((sum, file) => sum + gzipBytes(file), 0),
    limit: 80 * 1024,
  },
  { name: "store format chunk (gz)", actual: gzipBytes(formatJs), limit: 5 * 1024 },
  { name: "store logo-mark.webp (raw)", actual: rawBytes(logoMark), limit: 5 * 1024 },
  { name: "store phone hero artwork (raw)", actual: rawBytes(heroArt), limit: 36 * 1024 },
  { name: "store desktop hero artwork (raw)", actual: rawBytes(wideHeroArt), limit: 100 * 1024 },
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
  console.log(
    "SKIP store server.js (raw): apps/store/dist/server/server.js is only emitted when ALCHEMY_CLOUDFLARE_VITE_INJECTED=1",
  );
  console.log(
    "SKIP store inlineCss: apps/store/dist/server/server.js is only emitted when ALCHEMY_CLOUDFLARE_VITE_INJECTED=1",
  );
} else {
  const serverCode = readFileSync(storeServer, "utf8");
  const inlineCssMatch = /var inlineCss = (\{[\s\S]*?\n\});/u.exec(serverCode);

  const inlineCss = inlineCssMatch
    ? (JSON.parse(inlineCssMatch[1]) as { href?: string; css?: string })
    : null;

  const href = inlineCss?.href ?? "";
  const css = inlineCss?.css ?? "";

  const inlineOk =
    href.startsWith("/assets/virtual_solid-ssr-entry-client-") &&
    href.endsWith(".css") &&
    css.length > 0;

  console.log(
    `${inlineOk ? "PASS" : "FAIL"} store inlineCss: href=${JSON.stringify(href)} css=${(css.length / 1024).toFixed(2)} KB`,
  );

  if (!inlineOk) {
    failures.push(
      `store server.js inlineCss is empty or invalid (href=${JSON.stringify(href)}, css=${css.length} bytes)`,
    );
  }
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
