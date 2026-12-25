import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { CdpClient, waitForDevTools } from "./bench/cdp.mjs";
import {
  CHROME_BASE_ARGS,
  CHROME_PATHS,
  DEFAULT_TARGETS,
  PROFILES,
  SHOPPER_FLOWS,
  expandModes,
  fail,
  fetchTrace,
  kb,
  readOptions,
  sleep,
} from "./bench/config.mjs";
import { runJourneyOnce, summarizeJourney } from "./bench/journey.mjs";
import { measureOnce, summarize } from "./bench/metrics.mjs";
import { printTable } from "./bench/report.mjs";
import { SHOPPER_RUNNERS, summarizeShopper } from "./bench/shopper.mjs";

const quoteShell = (value) => `'${String(value).replaceAll("'", "'\\''")}'`;

const runRemote = (opts) =>
  new Promise((resolve, reject) => {
    const scriptDir = dirname(fileURLToPath(import.meta.url));

    const flags = [
      "--profile",
      opts.profile,
      "--mode",
      opts.mode,
      "--runs",
      String(opts.runs),
      "--sites",
      [...opts.sites].join(","),
      "--json",
    ];

    const remoteCmd = `d=$(mktemp -d); trap 'rm -rf "$d"' EXIT; tar -xf - -C "$d" && node "$d/bench-store.mjs" ${flags.map(quoteShell).join(" ")}`;

    const tar = spawn("tar", ["-cf", "-", "-C", scriptDir, "bench-store.mjs", "bench"], {
      stdio: ["ignore", "pipe", "inherit"],
    });

    const ssh = spawn("ssh", ["-o", "ConnectTimeout=10", opts.ssh, remoteCmd], {
      stdio: ["pipe", "pipe", "inherit"],
    });

    const chunks = [];
    ssh.stdin.on("error", () => {});
    tar.stdout.pipe(ssh.stdin);
    ssh.stdout.on("data", (c) => chunks.push(c));
    tar.on("error", reject);
    ssh.on("error", reject);
    tar.on("close", (code) => {
      if (code !== 0) reject(new Error(`tar exited ${code}`));
    });
    ssh.on("close", (code) => {
      if (code !== 0) return reject(new Error(`Remote bench exited ${code}`));

      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (err) {
        reject(err);
      }
    });
  });

const SHOPPER_LOGGERS = {
  ad: (s) =>
    `ok=${s.ok} cf=${s.cfCache} cache=${s.storeCache} ssr=${s.storeSsrMs} TTFB=${s.ttfbMs} LCP=${s.lcpMs} TBT=${s.tbtMs}`,
  search: (s) =>
    `ok=${s.ok} search=${s.searchMs}ms results=${s.resultCount} open=${s.openResultMs}ms inp=${s.inpMs}ms`,
  browse: (s) =>
    `ok=${s.ok} shelf=${s.shelfMs}ms cards=${s.cardCount} sort=${s.sortMs}ms p2=${s.page2Ms}ms pdp=${s.pdpMs}ms back=${s.backMs}ms(${s.backReqs}r) inp=${s.inpMs}ms`,
  menu: (s) =>
    `ok=${s.ok} open=${s.menuOpenMs}ms goals=${s.goalCount} nav=${s.goalNavMs}ms inp=${s.inpMs}ms`,
  scroll: (s) =>
    `ok=${s.ok} px=${s.scrolledPx} fps=${s.avgFps} dropped=${s.droppedFrames} max=${s.maxFrameMs}ms loaf=${s.loafCount}`,
};

const logShopperTrial = (pid, flow, run, s) => {
  process.stderr.write(`[${pid}/shopper:${flow} #${run + 1}] ${SHOPPER_LOGGERS[flow](s)}\n`);
};

const runLocal = async (opts) => {
  const chromePath =
    opts.chrome ||
    CHROME_PATHS.find((c) => c && existsSync(c)) ||
    fail("Chrome/Chromium binary not found; pass --chrome");

  const profileIds = opts.profile === "both" ? ["mobile-4g", "desktop"] : [opts.profile];
  const modes = expandModes(opts.mode);
  const targets = DEFAULT_TARGETS.filter((t) => opts.sites.has(t.site));
  const trace = await fetchTrace();
  const profileDir = mkdtempSync(join(tmpdir(), "amerik-bench-"));

  const chromeArgs = [
    ...CHROME_BASE_ARGS,
    `--remote-debugging-port=${opts.port}`,
    `--user-data-dir=${profileDir}`,
    "about:blank",
  ];

  const chrome = spawn(chromePath, chromeArgs, { stdio: ["ignore", "ignore", "pipe"] });
  let cdp = null;

  try {
    cdp = new CdpClient((await waitForDevTools(opts.port)).webSocketDebuggerUrl);
    await cdp.ready;
    const profiles = {};

    for (const pid of profileIds) {
      const profile = PROFILES[pid] ?? fail(`Unknown profile: ${pid}`);
      const bucket = {};

      for (const modeKey of ["cold", "warm"]) {
        if (!modes.has(modeKey)) continue;
        const results = [];

        for (const target of targets) {
          if (modeKey === "warm") await measureOnce(cdp, target.url, profile, false);
          const trials = [];

          for (let run = 0; run < opts.runs; run++) {
            const s = await measureOnce(cdp, target.url, profile, modeKey === "cold");
            trials.push(s);
            process.stderr.write(
              `[${pid}/${modeKey}] ${target.id} #${run + 1}: TTFB=${s.ttfbMs} FCP=${s.fcpMs} LCP=${s.lcpMs} TBT=${s.tbtMs} Load=${s.loadMs} Wire=${kb(s.totalBytes)}KB cached=${s.cachedReqs}/${s.reqCount} (${s.cfCache})\n`,
            );
          }

          results.push(summarize(target, profile, modeKey, trials));
        }

        bucket[modeKey] = results;
      }

      if (modes.has("journey") && opts.sites.has("beta")) {
        const journeyTrials = [];

        for (let run = 0; run < opts.runs; run++) {
          const sample = await runJourneyOnce(cdp, profile);
          journeyTrials.push(sample);
          process.stderr.write(
            `[${pid}/journey #${run + 1}] interactive=${sample.interactiveTotalMs}ms total=${sample.totalMs}ms inp=${sample.inpMs}ms tbt=${sample.tbtMs}ms wire=${sample.totalWireKb}KB reqs=${sample.totalReqs} cached=${sample.cachedReqs}\n`,
          );
        }

        bucket.journey = summarizeJourney(profile, journeyTrials);
      }

      const activeFlows = SHOPPER_FLOWS.filter((flow) => modes.has(flow));

      if (activeFlows.length > 0 && opts.sites.has("beta")) {
        const trialsByFlow = {};

        for (const flow of activeFlows) {
          const trials = [];

          for (let run = 0; run < opts.runs; run++) {
            const sample = await SHOPPER_RUNNERS[flow](cdp, profile);
            trials.push(sample);
            logShopperTrial(pid, flow, run, sample);
          }

          trialsByFlow[flow] = trials;
        }

        bucket.shopper = summarizeShopper(profile, trialsByFlow);
      }

      profiles[pid] = bucket;
    }

    return { trace, mode: opts.mode, runs: opts.runs, profiles };
  } finally {
    if (cdp) cdp.close();
    chrome.kill("SIGTERM");
    await sleep(300);
    rmSync(profileDir, { recursive: true, force: true });
  }
};

const opts = readOptions();

const report = opts.ssh ? await runRemote(opts) : await runLocal(opts);

const reportJson = `${JSON.stringify(report, null, 2)}\n`;

if (opts.out) writeFileSync(opts.out, reportJson, "utf8");

if (opts.json) process.stdout.write(reportJson);
else printTable(report);
