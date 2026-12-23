import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { startChrome } from "./profile-store/browser.mjs";
import { startEdge, startLink, startReadOnlyApi, startWorker } from "./profile-store/lab.mjs";
import { findProblems, printReport, summarize } from "./profile-store/report.mjs";
import { IMAGE_HOST, ROUTES, sleep } from "./profile-store/shared.mjs";
import { visit } from "./profile-store/visit.mjs";

const USAGE =
  "node scripts/profile-store.mjs --builds main=/path/to/checkout,new=. [--routes home,pdp,cat,checkout] [--runs 5] [--out profile.json]";

const parseArgs = (argv) => {
  const pairs = new Map();

  for (let i = 0; i < argv.length; i += 2) pairs.set(argv[i], argv[i + 1]);

  if (!pairs.get("--builds")) throw new Error(USAGE);

  return {
    builds: pairs
      .get("--builds")
      .split(",")
      .map((entry) => {
        const [label, dir] = entry.split("=");

        return { label, dir: resolve(dir) };
      }),
    routes: (pairs.get("--routes") ?? "home,pdp,cat,checkout").split(","),
    runs: Number(pairs.get("--runs") ?? 5),
    out: pairs.get("--out"),
  };
};

const main = async () => {
  const options = parseArgs(process.argv.slice(2));
  const work = mkdtempSync(join(tmpdir(), "profile-store-"));
  const cleanups = [];

  try {
    execFileSync(
      "openssl",
      "req -x509 -newkey rsa:2048 -nodes -keyout key.pem -out cert.pem -days 2 -subj /CN=localhost".split(
        " ",
      ),
      { cwd: work, stdio: "ignore" },
    );

    const link = startLink();
    cleanups.push(link.stop);
    const api = await startReadOnlyApi();
    cleanups.push(() => api.server.close());
    const sites = [];

    for (const build of options.builds) {
      const worker = await startWorker(work, build, api.port);
      cleanups.push(() => process.kill(-worker.child.pid));
      const edge = await startEdge(work, `http://127.0.0.1:${worker.port}`, link);
      cleanups.push(() => edge.server.close());
      sites.push({ label: build.label, origin: `https://127.0.0.1:${edge.port}` });
    }

    const images = await startEdge(work, `https://${IMAGE_HOST}`, link);
    cleanups.push(() => images.server.close());
    const chrome = await startChrome(work, images.port);
    cleanups.push(() => process.kill(-chrome.child.pid));
    cleanups.push(() => chrome.cdp.close());
    const report = { runs: options.runs, routes: {} };

    for (const route of options.routes) {
      const visits = new Map(sites.map((site) => [site.label, []]));

      for (const site of sites) await visit(chrome.cdp, site.origin + ROUTES[route], false);

      for (let run = 0; run < options.runs; run++)
        for (const site of run % 2 === 0 ? sites : sites.toReversed())
          visits.get(site.label).push(await visit(chrome.cdp, site.origin + ROUTES[route], false));

      report.routes[route] = {};

      for (const site of sites) {
        const deep = await visit(chrome.cdp, site.origin + ROUTES[route], true);
        report.routes[route][site.label] = {
          summary: summarize(visits.get(site.label)),
          problems: findProblems(deep),
          waterfall: deep.waterfall,
          trials: visits.get(site.label).map(({ fcp, lcp, tbt }) => ({ fcp, lcp, tbt })),
        };
      }
    }

    if (options.out) writeFileSync(options.out, JSON.stringify(report, null, 2));

    printReport(report);
  } finally {
    for (const cleanup of cleanups.toReversed()) cleanup();
    await sleep(500);
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
};

await main();

process.exit(0);
