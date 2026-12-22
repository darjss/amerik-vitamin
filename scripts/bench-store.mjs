import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_TARGETS = [
  "beta-home|beta|home|https://beta.amerikvitamin.mn/",
  "old-home|old|home|https://amerikvitamin.mn/",
  "beta-pdp|beta|pdp|https://beta.amerikvitamin.mn/p/micro-ingredients-triple-magnesium-complex-400-mg-300-capsules",
  "old-pdp|old|pdp|https://amerikvitamin.mn/products/micro-ingredients-triple-magnesium-complex-400-mg-300-capsules-7055",
  "beta-cat|beta|cat|https://beta.amerikvitamin.mn/c/magni-ba-erdes",
  "old-cat|old|cat|https://amerikvitamin.mn/products/category/magni-ba-erdes/",
].map((row) => {
  const [id, site, route, url] = row.split("|");

  return { id, site, route, url };
});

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

const VALID_MODES = new Set(["cold", "warm", "journey", "all"]);

const CHROME_BASE_ARGS =
  "--headless=new --no-sandbox --disable-gpu --disable-dev-shm-usage --disable-background-networking --disable-extensions --disable-sync --metrics-recording-only --no-first-run".split(
    " ",
  );

const CHROME_PATHS = [
  process.env.CHROME_PATH,
  ..."/usr/bin/google-chrome-stable /usr/bin/google-chrome /usr/bin/chromium /usr/bin/chromium-browser".split(
    " ",
  ),
];

const OBSERVER_SCRIPT = `(()=>{window.__PERF={fcp:null,lcp:null,lcpTag:null,lcpUrl:null,cls:0,longTasks:[]};let wv=0,ws=0,wp=0;const o=(t,cb)=>{try{new PerformanceObserver(cb).observe({type:t,buffered:true});}catch{}};o('paint',l=>{for(const e of l.getEntries())if(e.name==='first-contentful-paint'&&window.__PERF.fcp===null)window.__PERF.fcp=e.startTime;});o('largest-contentful-paint',l=>{const es=l.getEntries();if(es.length){const e=es[es.length-1];window.__PERF.lcp=e.startTime;window.__PERF.lcpTag=e.element?.tagName||null;window.__PERF.lcpUrl=e.url||e.element?.currentSrc||null;}});o('layout-shift',l=>{for(const e of l.getEntries()){if(e.hadRecentInput)continue;if(wv>0&&e.startTime-wp<1000&&e.startTime-ws<5000)wv+=e.value;else{wv=e.value;ws=e.startTime;}wp=e.startTime;if(wv>window.__PERF.cls)window.__PERF.cls=wv;}});o('longtask',l=>{for(const e of l.getEntries())window.__PERF.longTasks.push({start:e.startTime,duration:e.duration});});})();`;

const METRICS_EXPR = `(()=>{const nav=performance.getEntriesByType('navigation')[0];const jsDecodedBytes=performance.getEntriesByType('resource').filter(r=>r.initiatorType==='script'||/\\.m?js(\\?|$)/.test(r.name)).reduce((s,r)=>s+(r.decodedBodySize||0),0);const brokenImgs=Array.from(document.images).filter(i=>i.complete&&i.naturalWidth===0).length;const p=window.__PERF||{fcp:null,lcp:null,lcpTag:null,lcpUrl:null,cls:0,longTasks:[]};const loadMs=nav&&nav.loadEventEnd>0?nav.loadEventEnd-nav.startTime:null;const ttfbMs=nav&&nav.responseStart>0?nav.responseStart-nav.startTime:null;const fcp=p.fcp??0;const cutoff=(loadMs||15000)+1500;let tbtMs=0,maxLongTaskMs=0;for(const t of p.longTasks){if(t.duration>maxLongTaskMs)maxLongTaskMs=t.duration;if(t.start+t.duration>fcp&&t.start<cutoff)tbtMs+=Math.max(0,t.duration-50);}return{ttfbMs,fcpMs:p.fcp,lcpMs:p.lcp,lcpTag:p.lcpTag,lcpUrl:p.lcpUrl,loadMs,tbtMs,maxLongTaskMs,cls:p.cls,domNodes:document.querySelectorAll('*').length,jsDecodedBytes,brokenImgs};})()`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const now = () => performance.now();

const round = (v) => (Number.isFinite(v) ? Math.round(v) : null);

const kb = (bytes) => Number(((bytes ?? 0) / 1024).toFixed(1));

const fmtMs = (val) => (val === null ? "timeout" : `${val}ms`);

const fail = (msg) => {
  throw new Error(msg);
};

const parseArgs = (argv) => {
  const opts = {
    profile: "both",
    mode: "all",
    runs: 3,
    sites: new Set(["beta", "old"]),
    ssh: null,
    out: null,
    chrome: null,
    port: 19220 + Math.floor(Math.random() * 500),
    jsonOnly: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = argv[i + 1];

    if (a === "--json") {
      opts.jsonOnly = true;
      continue;
    }

    if (!v) continue;
    i += 1;

    if (a === "--profile") opts.profile = v;
    else if (a === "--mode") opts.mode = VALID_MODES.has(v) ? v : fail(`Invalid --mode: ${v}`);
    else if (a === "--runs")
      opts.runs =
        Number.isSafeInteger(Number(v)) && Number(v) >= 1
          ? Number(v)
          : fail(`Invalid --runs: ${v}`);
    else if (a === "--sites") opts.sites = new Set(v.split(","));
    else if (a === "--ssh") opts.ssh = v;
    else if (a === "--out") opts.out = v;
    else if (a === "--chrome") opts.chrome = v;
    else if (a === "--port") opts.port = Number(v);
    else i -= 1;
  }

  return opts;
};

const median = (vals) => {
  const s = vals.filter(Number.isFinite).sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);

  return s.length === 0 ? null : s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const fetchTrace = async () => {
  try {
    const raw = await (await fetch("https://beta.amerikvitamin.mn/cdn-cgi/trace")).text();
    const m = Object.fromEntries(raw.split("\n").map((l) => l.split("=")));

    return { colo: m.colo?.trim() ?? "unknown", loc: m.loc?.trim() ?? "unknown" };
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
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener("open", res, { once: true });
      this.ws.addEventListener("error", rej, { once: true });
    });

    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));

      if (msg.id) {
        const e = this.pending.get(msg.id);

        if (e) {
          this.pending.delete(msg.id);

          if (msg.error) e.rej(new Error(`${msg.error.code}: ${msg.error.message}`));
          else e.res(msg.result);
        }
      } else if (msg.method) {
        for (const fn of this.listeners.get(msg.method) ?? []) fn(msg.params, msg.sessionId);
      }
    });
  }

  on(method, fn) {
    this.listeners.set(method, [...(this.listeners.get(method) ?? []), fn]);
  }

  clearListeners() {
    this.listeners.clear();
  }

  send(method, params = {}, sessionId) {
    const id = ++this.id;
    const payload = sessionId ? { id, method, params, sessionId } : { id, method, params };

    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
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
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);

      if (r.ok) return await r.json();
    } catch {}

    await sleep(150);
  }

  throw new Error(`Chrome DevTools did not start on port ${port}`);
};

const setupSession = async (cdp, sid, p, cacheDisabled) => {
  await Promise.all([
    cdp.send("Page.enable", {}, sid),
    cdp.send("Network.enable", {}, sid),
    cdp.send("Runtime.enable", {}, sid),
    cdp.send("Network.setCacheDisabled", { cacheDisabled }, sid),
    cdp.send(
      "Emulation.setDeviceMetricsOverride",
      { width: p.width, height: p.height, deviceScaleFactor: p.dpr, mobile: p.mobile },
      sid,
    ),
  ]);

  if (p.cpuThrottle > 1)
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: p.cpuThrottle }, sid);

  if (p.network) await cdp.send("Network.emulateNetworkConditions", p.network, sid);
};

const createTracker = (cdp, sid) => {
  const s = {
    reqMeta: new Map(),
    mainDoc: { status: 0, cfCache: "none", url: "" },
    bytesByType: { Document: 0, Script: 0, Stylesheet: 0, Image: 0, Font: 0, Other: 0 },
    totalBytes: 0,
    reqCount: 0,
    cachedReqs: 0,
    failedReqs: 0,
    consoleErrors: 0,
    inFlight: new Set(),
    lastNet: now(),
  };

  const isMe = (id) => id === sid;

  cdp.on("Network.requestWillBeSent", (p, id) => {
    if (!isMe(id)) return;
    s.inFlight.add(p.requestId);
    s.lastNet = now();
  });

  cdp.on("Network.responseReceived", (p, id) => {
    if (!isMe(id)) return;
    const type = p.type || "Other";
    s.reqMeta.set(p.requestId, {
      type,
      fromCache: Boolean(p.response.fromDiskCache || p.response.fromPrefetchCache),
    });
    s.lastNet = now();

    if (type === "Document" && s.mainDoc.status === 0 && p.response.url.startsWith("http")) {
      const h = Object.fromEntries(
        Object.entries(p.response.headers || {}).map(([k, v]) => [k.toLowerCase(), String(v)]),
      );

      s.mainDoc = {
        status: p.response.status,
        cfCache: h["cf-cache-status"] || "none",
        url: p.response.url,
      };
    }
  });

  cdp.on("Network.loadingFinished", (p, id) => {
    if (!isMe(id)) return;
    s.inFlight.delete(p.requestId);
    s.lastNet = now();
    s.reqCount += 1;
    const meta = s.reqMeta.get(p.requestId);
    const size = p.encodedDataLength || 0;
    s.totalBytes += size;

    if (meta?.fromCache) s.cachedReqs += 1;
    s.bytesByType[meta && s.bytesByType[meta.type] !== undefined ? meta.type : "Other"] += size;
  });

  cdp.on("Network.loadingFailed", (p, id) => {
    if (!isMe(id)) return;
    s.inFlight.delete(p.requestId);
    s.lastNet = now();

    if (!p.canceled) s.failedReqs += 1;
  });

  cdp.on("Runtime.exceptionThrown", (_p, id) => {
    if (isMe(id)) s.consoleErrors += 1;
  });

  return s;
};

const snap = ({ totalBytes, bytesByType, reqCount, cachedReqs }) => ({
  totalBytes,
  scriptBytes: bytesByType.Script,
  reqCount,
  cachedReqs,
});

const delta = (a, b) => ({
  wireKb: kb(b.totalBytes - a.totalBytes),
  scriptKb: kb(b.scriptBytes - a.scriptBytes),
  reqs: b.reqCount - a.reqCount,
  cachedReqs: b.cachedReqs - a.cachedReqs,
});

const evalVal = async (cdp, sid, expression) =>
  (await cdp.send("Runtime.evaluate", { returnByValue: true, expression }, sid)).result?.value;

const onLoadOnce = (cdp, sid) =>
  new Promise((res) => cdp.on("Page.loadEventFired", (_p, id) => id === sid && res()));

const waitFor = async (cdp, sid, expr, timeoutMs = 15000) => {
  for (const end = now() + timeoutMs; now() < end; await sleep(80))
    if (await evalVal(cdp, sid, expr)) return true;

  return false;
};

const waitQuiet = async (s, quietMs = 450, timeoutMs = 5000) => {
  for (const end = now() + timeoutMs; now() < end; await sleep(80))
    if (s.inFlight.size === 0 && now() - s.lastNet >= quietMs) return;
};

const raceLoad = async (loaded, timeoutMs = 25000) => {
  let timedOut = false;
  let timer;
  await Promise.race([
    loaded,
    new Promise((r) => {
      timer = setTimeout(() => {
        timedOut = true;
        r();
      }, timeoutMs);
    }),
  ]);
  clearTimeout(timer);

  return timedOut;
};

const withTab = async (cdp, fn, isolateContext = false) => {
  const browserContextId = isolateContext
    ? (await cdp.send("Target.createBrowserContext", { disposeOnDetach: true })).browserContextId
    : undefined;

  const { targetId } = await cdp.send(
    "Target.createTarget",
    browserContextId ? { url: "about:blank", browserContextId } : { url: "about:blank" },
  );

  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });

  try {
    return await fn(sessionId);
  } finally {
    cdp.clearListeners();
    const warn = (l) => (e) => process.stderr.write(`${l} warning: ${String(e)}\n`);
    await cdp.send("Target.closeTarget", { targetId }).catch(warn("closeTarget"));

    if (browserContextId) {
      await cdp
        .send("Target.disposeBrowserContext", { browserContextId })
        .catch(warn("disposeContext"));
    }
  }
};

const measureOnce = (cdp, url, profile, cacheDisabled) =>
  withTab(cdp, async (sid) => {
    const t = createTracker(cdp, sid);
    const loaded = onLoadOnce(cdp, sid);
    await setupSession(cdp, sid, profile, cacheDisabled);
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: OBSERVER_SCRIPT }, sid);
    await cdp.send("Page.navigate", { url }, sid);
    const timedOut = await raceLoad(loaded);
    await sleep(1500);
    const m = await evalVal(cdp, sid, METRICS_EXPR);

    return {
      status: t.mainDoc.status,
      timedOut,
      cfCache: t.mainDoc.cfCache,
      ttfbMs: round(m.ttfbMs),
      fcpMs: round(m.fcpMs),
      lcpMs: round(m.lcpMs),
      tbtMs: Math.round(m.tbtMs ?? 0),
      loadMs: timedOut ? null : round(m.loadMs),
      cls: Number((m.cls ?? 0).toFixed(4)),
      domNodes: m.domNodes,
      totalBytes: t.totalBytes,
      bytesByType: t.bytesByType,
      reqCount: t.reqCount,
      cachedReqs: t.cachedReqs,
      failedReqs: t.failedReqs,
      consoleErrors: t.consoleErrors,
    };
  });

const clickWait = async (cdp, sid, clickJs, readyJs) =>
  (await evalVal(cdp, sid, clickJs)) ? waitFor(cdp, sid, readyJs) : false;

const runJourneyOnce = (cdp, profile, url = "https://beta.amerikvitamin.mn/") =>
  withTab(
    cdp,
    async (sid) => {
      const t = createTracker(cdp, sid);
      const loaded = onLoadOnce(cdp, sid);
      await setupSession(cdp, sid, profile, false);
      const start = now();
      const zero = { totalBytes: 0, scriptBytes: 0, reqCount: 0, cachedReqs: 0 };
      const steps = [];

      const runStep = async (step, fn) => {
        const t0 = now();
        const before = steps.length === 0 ? zero : snap(t);
        const ok = await fn();
        await waitQuiet(t);
        steps.push({
          step,
          ok: Boolean(ok),
          durationMs: Math.round(now() - t0),
          ...delta(before, snap(t)),
        });
      };

      await runStep("home", async () => {
        const nav = await cdp.send("Page.navigate", { url }, sid);
        const timedOut = await raceLoad(loaded);

        if (nav?.errorText || timedOut) return false;

        return Boolean(
          await evalVal(cdp, sid, `Boolean(document.querySelector('a[href^="/p/"]'))`),
        );
      });

      await runStep("pdp", () =>
        clickWait(
          cdp,
          sid,
          `(()=>{const s=Array.from(document.querySelectorAll('article.product-card')).find(c=>c.querySelector('button[data-cart-seed]')||c.textContent.includes('+ Сагс'));const a=(s||document).querySelector('a[href^="/p/"]');if(!a)return false;a.click();return true;})()`,
          `location.pathname.startsWith('/p/')&&Boolean(document.querySelector('h1'))`,
        ),
      );

      await runStep("cart", () =>
        clickWait(
          cdp,
          sid,
          `(()=>{const add=Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Сагс')&&b.getAttribute('aria-label')!=='Сагс нээх');if(add)add.click();const open=document.querySelector('button[aria-label="Сагс нээх"]');if(!open)return false;open.click();return true;})()`,
          `Boolean(document.querySelector('a[href="/checkout"]'))`,
        ),
      );

      await runStep("checkout", () =>
        clickWait(
          cdp,
          sid,
          `(()=>{const a=document.querySelector('a[href="/checkout"]');if(!a)return false;a.click();return true;})()`,
          `location.pathname==='/checkout'&&Boolean(document.querySelector('form input'))`,
        ),
      );

      return {
        url,
        profile: profile.id,
        totalMs: Math.round(now() - start),
        totalWireKb: kb(t.totalBytes),
        totalReqs: t.reqCount,
        cachedReqs: t.cachedReqs,
        consoleErrors: t.consoleErrors,
        failedReqs: t.failedReqs,
        steps,
      };
    },
    true,
  );

const summarizeJourney = (profile, trials) => {
  const medF = (trials, fn, d = 0) => round(median(trials.map(fn))) ?? d;
  const med1 = (trials, fn) => Number((median(trials.map(fn)) ?? 0).toFixed(1));

  return {
    url: trials[0]?.url ?? "https://beta.amerikvitamin.mn/",
    profile: profile.id,
    runs: trials.length,
    totalMs: medF(trials, (t) => t.totalMs),
    totalWireKb: med1(trials, (t) => t.totalWireKb),
    totalReqs: medF(trials, (t) => t.totalReqs),
    cachedReqs: medF(trials, (t) => t.cachedReqs),
    consoleErrors: medF(trials, (t) => t.consoleErrors),
    failedReqs: medF(trials, (t) => t.failedReqs),
    steps: (trials[0]?.steps ?? []).map((step, i) => ({
      step: step.step,
      ok: trials.every((t) => t.steps[i]?.ok),
      durationMs: medF(trials, (t) => t.steps[i]?.durationMs),
      wireKb: med1(trials, (t) => t.steps[i]?.wireKb),
      scriptKb: med1(trials, (t) => t.steps[i]?.scriptKb),
      reqs: medF(trials, (t) => t.steps[i]?.reqs),
      cachedReqs: medF(trials, (t) => t.steps[i]?.cachedReqs),
    })),
    trials,
  };
};

const summarize = (target, profile, mode, trials) => {
  const med = (fn) => round(median(trials.map(fn)));

  return {
    ...target,
    profile: profile.id,
    mode,
    runs: trials.length,
    median: {
      cfCache: trials.map((t) => t.cfCache).join("/"),
      ttfbMs: med((t) => t.ttfbMs),
      fcpMs: med((t) => t.fcpMs),
      lcpMs: med((t) => t.lcpMs),
      tbtMs: med((t) => t.tbtMs) ?? 0,
      loadMs: med((t) => t.loadMs),
      cls: Number((median(trials.map((t) => t.cls)) ?? 0).toFixed(4)),
      domNodes: med((t) => t.domNodes) ?? 0,
      totalKb: kb(median(trials.map((t) => t.totalBytes)) ?? 0),
      jsWireKb: kb(median(trials.map((t) => t.bytesByType.Script)) ?? 0),
      imgKb: kb(median(trials.map((t) => t.bytesByType.Image)) ?? 0),
      reqCount: med((t) => t.reqCount) ?? 0,
      cachedReqs: med((t) => t.cachedReqs) ?? 0,
      consoleErrors: med((t) => t.consoleErrors) ?? 0,
      failedReqs: med((t) => t.failedReqs) ?? 0,
    },
    trials,
  };
};

const emitReport = (report, jsonOnly) =>
  jsonOnly ? process.stdout.write(`${JSON.stringify(report, null, 2)}\n`) : printTable(report);

const runRemote = (opts) =>
  new Promise((resolve, reject) => {
    const source = readFileSync(fileURLToPath(import.meta.url), "utf8");
    const flags = `--profile ${opts.profile} --mode ${opts.mode} --runs ${opts.runs} --sites ${[...opts.sites].join(",")} --json`;

    const child = spawn(
      "ssh",
      [
        "-o",
        "ConnectTimeout=10",
        opts.ssh,
        "node",
        "--input-type=module",
        "-",
        ...flags.split(" "),
      ],
      { stdio: ["pipe", "pipe", "inherit"] },
    );

    const chunks = [];
    child.stdout.on("data", (c) => chunks.push(c));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) return reject(new Error(`Remote bench exited ${code}`));

      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8").trim());

        if (opts.out) writeFileSync(opts.out, `${JSON.stringify(parsed, null, 2)}\n`, "utf8");
        resolve(parsed);
      } catch (err) {
        reject(err);
      }
    });
    child.stdin.write(source);
    child.stdin.end();
  });

const printTable = (report) => {
  console.log(
    `\nVantage: colo=${report.trace.colo} loc=${report.trace.loc} | mode=${report.mode} | runs=${report.runs}`,
  );

  for (const [pid, b] of Object.entries(report.profiles)) {
    console.log(`\n=== ${PROFILES[pid].label} ===`);

    for (const k of ["cold", "warm"]) {
      if (!b[k]?.length) continue;
      console.log(`\n[${k}]`);
      console.table(
        b[k].map(({ id, median: m }) => ({
          target: id,
          cf: m.cfCache,
          ttfb: fmtMs(m.ttfbMs),
          fcp: fmtMs(m.fcpMs),
          lcp: fmtMs(m.lcpMs),
          tbt: `${m.tbtMs}ms`,
          load: fmtMs(m.loadMs),
          imgKb: `${m.imgKb}KB`,
          jsKb: `${m.jsWireKb}KB`,
          wireKb: `${m.totalKb}KB`,
          reqs: `${m.reqCount} (${m.cachedReqs}c)`,
        })),
      );
    }

    if (b.journey) {
      const j = b.journey;
      console.log(
        `\n[journey] total=${j.totalMs}ms wire=${j.totalWireKb}KB reqs=${j.totalReqs} cached=${j.cachedReqs} errs=${j.consoleErrors}`,
      );
      console.table(j.steps);
    }
  }
};

const runLocal = async (opts) => {
  const chromePath =
    opts.chrome ||
    CHROME_PATHS.find((c) => c && existsSync(c)) ||
    fail("Chrome/Chromium binary not found; pass --chrome");

  const profileIds = opts.profile === "both" ? ["mobile-4g", "desktop"] : [opts.profile];
  const modes = opts.mode === "all" ? ["cold", "warm", "journey"] : [opts.mode];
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
        if (!modes.includes(modeKey)) continue;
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

      if (modes.includes("journey") && opts.sites.has("beta")) {
        const journeyTrials = [];

        for (let run = 0; run < opts.runs; run++) {
          const sample = await runJourneyOnce(cdp, profile);
          journeyTrials.push(sample);
          process.stderr.write(
            `[${pid}/journey #${run + 1}] total=${sample.totalMs}ms wire=${sample.totalWireKb}KB reqs=${sample.totalReqs} cached=${sample.cachedReqs}\n`,
          );
        }

        bucket.journey = summarizeJourney(profile, journeyTrials);
      }

      profiles[pid] = bucket;
    }

    const report = { trace, mode: opts.mode, runs: opts.runs, profiles };

    if (opts.out) writeFileSync(opts.out, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    emitReport(report, opts.jsonOnly);

    return report;
  } finally {
    if (cdp) cdp.close();
    chrome.kill("SIGTERM");
    await sleep(300);
    rmSync(profileDir, { recursive: true, force: true });
  }
};

const opts = parseArgs(process.argv.slice(2));

const report = opts.ssh ? await runRemote(opts) : await runLocal(opts);

if (opts.ssh) emitReport(report, opts.jsonOnly);
