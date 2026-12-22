import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_TARGETS = [
  {
    id: "beta-home",
    label: "Beta / (Home)",
    site: "beta",
    route: "home",
    url: "https://beta.amerikvitamin.mn/",
  },
  {
    id: "old-home",
    label: "Old vit-store / (Home)",
    site: "old",
    route: "home",
    url: "https://amerikvitamin.mn/",
  },
  {
    id: "beta-pdp",
    label: "Beta /p/:slug (PDP)",
    site: "beta",
    route: "pdp",
    url: "https://beta.amerikvitamin.mn/p/micro-ingredients-triple-magnesium-complex-400-mg-300-capsules",
  },
  {
    id: "old-pdp",
    label: "Old /products/:slug (PDP)",
    site: "old",
    route: "pdp",
    url: "https://amerikvitamin.mn/products/micro-ingredients-triple-magnesium-complex-400-mg-300-capsules-7055",
  },
  {
    id: "beta-cat",
    label: "Beta /c/magni-ba-erdes",
    site: "beta",
    route: "cat",
    url: "https://beta.amerikvitamin.mn/c/magni-ba-erdes",
  },
  {
    id: "old-cat",
    label: "Old /products/category/magni-ba-erdes/",
    site: "old",
    route: "cat",
    url: "https://amerikvitamin.mn/products/category/magni-ba-erdes/",
  },
];

const PROFILES = {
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
      downloadThroughput: Math.round((1.6 * 1024 * 1024) / 8),
      uploadThroughput: Math.round((0.75 * 1024 * 1024) / 8),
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

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "/usr/bin/google-chrome-stable",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
];

const OBSERVER_SCRIPT = `(() => {
  window.__PERF = { fcp: null, lcp: null, lcpTag: null, lcpUrl: null, cls: 0, longTasks: [] };
  let winVal = 0, winStart = 0, winPrev = 0;
  const obs = (type, cb) => { try { new PerformanceObserver(cb).observe({ type, buffered: true }); } catch {} };
  obs('paint', (l) => { for (const e of l.getEntries()) if (e.name === 'first-contentful-paint' && window.__PERF.fcp === null) window.__PERF.fcp = e.startTime; });
  obs('largest-contentful-paint', (l) => { const es = l.getEntries(); if (es.length) { const e = es[es.length - 1]; window.__PERF.lcp = e.startTime; window.__PERF.lcpTag = e.element ? e.element.tagName : null; window.__PERF.lcpUrl = e.url || (e.element && e.element.currentSrc) || null; } });
  obs('layout-shift', (l) => {
    for (const e of l.getEntries()) {
      if (e.hadRecentInput) continue;
      if (winVal > 0 && e.startTime - winPrev < 1000 && e.startTime - winStart < 5000) { winVal += e.value; } else { winVal = e.value; winStart = e.startTime; }
      winPrev = e.startTime;
      if (winVal > window.__PERF.cls) window.__PERF.cls = winVal;
    }
  });
  obs('longtask', (l) => { for (const e of l.getEntries()) window.__PERF.longTasks.push({ start: e.startTime, duration: e.duration }); });
})();`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const parseArgs = (argv) => {
  const opts = {
    profile: "both",
    runs: 3,
    sites: new Set(["beta", "old"]),
    ssh: null,
    out: null,
    chrome: null,
    port: 19220 + Math.floor(Math.random() * 500),
    jsonOnly: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];

    if (arg === "--profile" && argv[i + 1]) {
      opts.profile = argv[++i];
    } else if (arg === "--runs" && argv[i + 1]) {
      const rawRuns = argv[++i];
      const parsedRuns = Number(rawRuns);

      if (!Number.isSafeInteger(parsedRuns) || parsedRuns < 1) {
        throw new Error(`Invalid --runs value (expected positive integer): ${rawRuns}`);
      }

      opts.runs = parsedRuns;
    } else if (arg === "--sites" && argv[i + 1]) {
      opts.sites = new Set(argv[++i].split(","));
    } else if (arg === "--ssh" && argv[i + 1]) {
      opts.ssh = argv[++i];
    } else if (arg === "--out" && argv[i + 1]) {
      opts.out = argv[++i];
    } else if (arg === "--chrome" && argv[i + 1]) {
      opts.chrome = argv[++i];
    } else if (arg === "--port" && argv[i + 1]) {
      opts.port = Number(argv[++i]);
    } else if (arg === "--json") {
      opts.jsonOnly = true;
    }
  }

  return opts;
};

const resolveChrome = (explicit) => {
  if (explicit) {
    return explicit;
  }

  for (const candidate of CHROME_CANDIDATES) {
    if (candidate && existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error("Chrome/Chromium binary not found; pass --chrome /path/to/chrome");
};

const median = (values) => {
  const clean = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);

  if (clean.length === 0) {
    return null;
  }

  const mid = Math.floor(clean.length / 2);

  return clean.length % 2 === 1 ? clean[mid] : (clean[mid - 1] + clean[mid]) / 2;
};

const fetchTrace = async () => {
  try {
    const res = await fetch("https://beta.amerikvitamin.mn/cdn-cgi/trace");
    const text = await res.text();
    const fields = {};

    for (const line of text.split("\n")) {
      const idx = line.indexOf("=");

      if (idx > 0) {
        fields[line.slice(0, idx)] = line.slice(idx + 1).trim();
      }
    }

    return { colo: fields.colo ?? "unknown", loc: fields.loc ?? "unknown" };
  } catch {
    return { colo: "unknown", loc: "unknown" };
  }
};

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });

    this.ws.addEventListener("message", (event) => {
      const msg = JSON.parse(String(event.data));

      if (msg.id) {
        const entry = this.pending.get(msg.id);

        if (entry) {
          this.pending.delete(msg.id);

          if (msg.error) {
            entry.reject(new Error(`${msg.error.code}: ${msg.error.message}`));
          } else {
            entry.resolve(msg.result);
          }
        }
      } else if (msg.method) {
        const list = this.listeners.get(msg.method);

        if (list) {
          for (const fn of list) {
            fn(msg.params, msg.sessionId);
          }
        }
      }
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) {
      this.listeners.set(method, []);
    }

    this.listeners.get(method).push(fn);
  }

  clearListeners() {
    this.listeners.clear();
  }

  send(method, params = {}, sessionId) {
    const id = ++this.id;
    const payload = sessionId ? { id, method, params, sessionId } : { id, method, params };

    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }

  close() {
    this.ws.close();
  }
}

const waitForDevTools = async (port) => {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);

      if (res.ok) {
        return await res.json();
      }
    } catch {
      await sleep(150);
      continue;
    }

    await sleep(150);
  }

  throw new Error(`Chrome DevTools did not start on port ${port}`);
};

const measureOnce = async (cdp, url, profile) => {
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const reqMeta = new Map();
  let mainDoc = { status: 0, cfCache: "none", cacheControl: "none", url: "" };
  const bytesByType = { Document: 0, Script: 0, Stylesheet: 0, Image: 0, Font: 0, Other: 0 };
  let totalBytes = 0;
  let reqCount = 0;
  let imgReqs = 0;
  let failedReqs = 0;
  let consoleErrors = 0;
  let resolveLoad = () => {};

  const loadPromise = new Promise((resolve) => {
    resolveLoad = resolve;
  });

  cdp.on("Network.responseReceived", (params, sid) => {
    if (sid !== sessionId) {
      return;
    }

    const type = params.type || "Other";
    reqMeta.set(params.requestId, {
      type,
      url: params.response.url,
      status: params.response.status,
    });

    if (type === "Image") {
      imgReqs += 1;
    }

    if (type === "Document" && mainDoc.status === 0 && params.response.url.startsWith("http")) {
      const hdrs = Object.fromEntries(
        Object.entries(params.response.headers || {}).map(([k, v]) => [k.toLowerCase(), String(v)]),
      );

      mainDoc = {
        status: params.response.status,
        cfCache: hdrs["cf-cache-status"] || "none",
        cacheControl: hdrs["cache-control"] || "none",
        url: params.response.url,
      };
    }
  });

  cdp.on("Network.loadingFinished", (params, sid) => {
    if (sid !== sessionId) {
      return;
    }

    reqCount += 1;
    const meta = reqMeta.get(params.requestId);
    const size = params.encodedDataLength || 0;
    totalBytes += size;
    const key = meta && bytesByType[meta.type] !== undefined ? meta.type : "Other";
    bytesByType[key] += size;
  });

  cdp.on("Network.loadingFailed", (params, sid) => {
    if (sid !== sessionId || params.canceled) {
      return;
    }

    failedReqs += 1;
  });

  cdp.on("Runtime.exceptionThrown", (_params, sid) => {
    if (sid === sessionId) {
      consoleErrors += 1;
    }
  });

  cdp.on("Page.loadEventFired", (_params, sid) => {
    if (sid === sessionId) {
      resolveLoad();
    }
  });

  try {
    await cdp.send("Page.enable", {}, sessionId);
    await cdp.send("Network.enable", {}, sessionId);
    await cdp.send("Runtime.enable", {}, sessionId);
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: true }, sessionId);
    await cdp.send(
      "Emulation.setDeviceMetricsOverride",
      {
        width: profile.width,
        height: profile.height,
        deviceScaleFactor: profile.dpr,
        mobile: profile.mobile,
      },
      sessionId,
    );

    if (profile.cpuThrottle > 1) {
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: profile.cpuThrottle }, sessionId);
    }

    if (profile.network) {
      await cdp.send("Network.emulateNetworkConditions", profile.network, sessionId);
    }

    await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: OBSERVER_SCRIPT }, sessionId);
    await cdp.send("Page.navigate", { url }, sessionId);

    let timedOut = false;
    let loadTimer;

    const timeoutPromise = new Promise((resolve) => {
      loadTimer = setTimeout(() => {
        timedOut = true;
        resolve();
      }, 25000);
    });

    await Promise.race([loadPromise, timeoutPromise]);
    clearTimeout(loadTimer);
    await sleep(1500);

    const evalRes = await cdp.send(
      "Runtime.evaluate",
      {
        returnByValue: true,
        expression: `(() => {
          const nav = performance.getEntriesByType('navigation')[0];
          const jsDecoded = performance.getEntriesByType('resource')
            .filter((r) => r.initiatorType === 'script' || /\\.m?js(\\?|$)/.test(r.name))
            .reduce((sum, r) => sum + (r.decodedBodySize || 0), 0);
          const brokenImgs = Array.from(document.images).filter((i) => i.complete && i.naturalWidth === 0).length;
          const p = window.__PERF || { fcp: null, lcp: null, lcpTag: null, lcpUrl: null, cls: 0, longTasks: [] };
          const loadMs = nav && nav.loadEventEnd > 0 ? nav.loadEventEnd - nav.startTime : null;
          const ttfbMs = nav && nav.responseStart > 0 ? nav.responseStart - nav.startTime : null;
          const fcp = p.fcp ?? 0;
          const cutoff = (loadMs || 15000) + 1500;
          let tbt = 0, maxLongTask = 0;
          for (const t of p.longTasks) {
            if (t.duration > maxLongTask) maxLongTask = t.duration;
            if (t.start + t.duration > fcp && t.start < cutoff) tbt += Math.max(0, t.duration - 50);
          }
          return { ttfbMs, fcpMs: p.fcp, lcpMs: p.lcp, lcpTag: p.lcpTag, lcpUrl: p.lcpUrl, loadMs, tbtMs: tbt, maxLongTaskMs: maxLongTask, cls: p.cls, domNodes: document.querySelectorAll('*').length, jsDecodedBytes: jsDecoded, brokenImgs };
        })()`,
      },
      sessionId,
    );

    const metrics = evalRes.result.value;
    const roundOrNull = (v) => (Number.isFinite(v) ? Math.round(v) : null);

    return {
      status: mainDoc.status,
      timedOut,
      cfCache: mainDoc.cfCache,
      cacheControl: mainDoc.cacheControl,
      ttfbMs: roundOrNull(metrics.ttfbMs),
      fcpMs: roundOrNull(metrics.fcpMs),
      lcpMs: roundOrNull(metrics.lcpMs),
      lcpTag: metrics.lcpTag,
      lcpUrl: metrics.lcpUrl,
      tbtMs: Math.round(metrics.tbtMs ?? 0),
      maxLongTaskMs: Math.round(metrics.maxLongTaskMs ?? 0),
      loadMs: timedOut ? null : roundOrNull(metrics.loadMs),
      cls: Number((metrics.cls ?? 0).toFixed(4)),
      domNodes: metrics.domNodes,
      totalBytes,
      bytesByType,
      jsDecodedBytes: metrics.jsDecodedBytes,
      imgReqs,
      reqCount,
      failedReqs,
      consoleErrors,
      brokenImgs: metrics.brokenImgs,
    };
  } finally {
    cdp.clearListeners();

    try {
      await cdp.send("Target.closeTarget", { targetId });
    } catch (err) {
      process.stderr.write(`closeTarget warning: ${String(err)}\n`);
    }
  }
};

const summarizeTarget = (target, profile, trials) => {
  const medMs = (fn) => {
    const val = median(trials.map(fn));

    return val === null ? null : Math.round(val);
  };

  return {
    id: target.id,
    label: target.label,
    site: target.site,
    route: target.route,
    url: target.url,
    profile: profile.id,
    runs: trials.length,
    timedOutRuns: trials.filter((t) => t.timedOut).length,
    median: {
      status: trials[0]?.status ?? 0,
      cfCache: trials.map((t) => t.cfCache).join("/"),
      ttfbMs: medMs((t) => t.ttfbMs),
      fcpMs: medMs((t) => t.fcpMs),
      lcpMs: medMs((t) => t.lcpMs),
      lcpTag: trials[trials.length - 1]?.lcpTag ?? null,
      lcpUrl: trials[trials.length - 1]?.lcpUrl ?? null,
      tbtMs: Math.round(median(trials.map((t) => t.tbtMs)) ?? 0),
      maxLongTaskMs: Math.round(median(trials.map((t) => t.maxLongTaskMs)) ?? 0),
      loadMs: medMs((t) => t.loadMs),
      cls: Number((median(trials.map((t) => t.cls)) ?? 0).toFixed(4)),
      domNodes: Math.round(median(trials.map((t) => t.domNodes)) ?? 0),
      totalKb: Number(((median(trials.map((t) => t.totalBytes)) ?? 0) / 1024).toFixed(1)),
      jsWireKb: Number(((median(trials.map((t) => t.bytesByType.Script)) ?? 0) / 1024).toFixed(1)),
      jsDecodedKb: Number(((median(trials.map((t) => t.jsDecodedBytes)) ?? 0) / 1024).toFixed(1)),
      imgKb: Number(((median(trials.map((t) => t.bytesByType.Image)) ?? 0) / 1024).toFixed(1)),
      imgReqs: Math.round(median(trials.map((t) => t.imgReqs)) ?? 0),
      reqCount: Math.round(median(trials.map((t) => t.reqCount)) ?? 0),
      failedReqs: Math.round(median(trials.map((t) => t.failedReqs)) ?? 0),
      consoleErrors: Math.round(median(trials.map((t) => t.consoleErrors)) ?? 0),
      brokenImgs: Math.round(median(trials.map((t) => t.brokenImgs)) ?? 0),
    },
    trials,
  };
};

const runRemote = (opts) =>
  new Promise((resolve, reject) => {
    const scriptPath = fileURLToPath(import.meta.url);
    const source = readFileSync(scriptPath, "utf8");

    const remoteArgs = [
      "node",
      "--input-type=module",
      "-",
      "--profile",
      opts.profile,
      "--runs",
      String(opts.runs),
      "--sites",
      Array.from(opts.sites).join(","),
      "--json",
    ];

    const child = spawn("ssh", ["-o", "ConnectTimeout=10", opts.ssh, ...remoteArgs], {
      stdio: ["pipe", "pipe", "inherit"],
    });

    const chunks = [];
    child.stdout.on("data", (chunk) => chunks.push(chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`Remote bench on ${opts.ssh} exited with code ${code}`));

        return;
      }

      try {
        const raw = Buffer.concat(chunks).toString("utf8").trim();
        const parsed = JSON.parse(raw);

        if (opts.out) {
          writeFileSync(opts.out, `${JSON.stringify(parsed, null, 2)}\n`, "utf8");
        }

        resolve(parsed);
      } catch (err) {
        reject(err);
      }
    });

    child.stdin.write(source);
    child.stdin.end();
  });

const fmtMs = (val) => (val === null ? "timeout" : `${val}ms`);

const printTable = (report) => {
  console.log(`\nVantage: colo=${report.trace.colo} loc=${report.trace.loc} | runs=${report.runs}`);

  for (const [profileId, results] of Object.entries(report.profiles)) {
    console.log(`\n=== ${PROFILES[profileId].label} ===`);

    const rows = results.map((r) => ({
      target: r.id,
      cf: r.median.cfCache,
      ttfb: fmtMs(r.median.ttfbMs),
      fcp: fmtMs(r.median.fcpMs),
      lcp: fmtMs(r.median.lcpMs),
      tbt: `${r.median.tbtMs}ms`,
      load: fmtMs(r.median.loadMs),
      imgKb: `${r.median.imgKb}KB`,
      jsKb: `${r.median.jsWireKb}KB`,
      wireKb: `${r.median.totalKb}KB`,
      reqs: r.median.reqCount,
      dom: r.median.domNodes,
    }));

    console.table(rows);
  }
};

const runLocal = async (opts) => {
  const chromePath = resolveChrome(opts.chrome);
  const profileIds = opts.profile === "both" ? ["mobile-4g", "desktop"] : [opts.profile];
  const targets = DEFAULT_TARGETS.filter((t) => opts.sites.has(t.site));
  const trace = await fetchTrace();
  const profileDir = mkdtempSync(join(tmpdir(), "amerik-bench-"));

  const chrome = spawn(
    chromePath,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--disable-background-networking",
      "--disable-extensions",
      "--disable-sync",
      "--metrics-recording-only",
      "--no-first-run",
      `--remote-debugging-port=${opts.port}`,
      `--user-data-dir=${profileDir}`,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );

  let cdp = null;

  try {
    const version = await waitForDevTools(opts.port);
    cdp = new CdpClient(version.webSocketDebuggerUrl);
    await cdp.ready;

    const profilesReport = {};

    for (const profileId of profileIds) {
      const profile = PROFILES[profileId];

      if (!profile) {
        throw new Error(`Unknown profile: ${profileId}`);
      }

      const results = [];

      for (const target of targets) {
        const trials = [];

        for (let run = 0; run < opts.runs; run++) {
          const sample = await measureOnce(cdp, target.url, profile);
          trials.push(sample);
          process.stderr.write(
            `[${profileId}] ${target.id} #${run + 1}: TTFB=${sample.ttfbMs} FCP=${sample.fcpMs} LCP=${sample.lcpMs} TBT=${sample.tbtMs} Load=${sample.loadMs} Img=${(sample.bytesByType.Image / 1024).toFixed(1)}KB (${sample.cfCache})\n`,
          );
        }

        results.push(summarizeTarget(target, profile, trials));
      }

      profilesReport[profileId] = results;
    }

    const report = { trace, runs: opts.runs, profiles: profilesReport };

    if (opts.out) {
      writeFileSync(opts.out, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    }

    if (opts.jsonOnly) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      printTable(report);
    }

    return report;
  } finally {
    if (cdp) {
      cdp.close();
    }

    chrome.kill("SIGTERM");
    await sleep(300);
    rmSync(profileDir, { recursive: true, force: true });
  }
};

const main = async () => {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.ssh) {
    const report = await runRemote(opts);

    if (opts.jsonOnly) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      printTable(report);
    }

    return;
  }

  await runLocal(opts);
};

await main();
