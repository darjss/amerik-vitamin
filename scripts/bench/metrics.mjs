import { createTracker, evalVal, onLoadOnce, raceLoad, setupSession, withTab } from "./cdp.mjs";
import { kb, medRound, median, round, sleep } from "./config.mjs";

export const OBSERVER_SCRIPT = `(()=>{
  const calcInp = (map) => {
    const vals = Array.from(map.values()).sort((a, b) => b - a);
    if (!vals.length) return null;
    const idx = vals.length >= 50 ? Math.min(vals.length - 1, Math.floor(vals.length * 0.02)) : 0;
    return vals[idx];
  };
  const interactions = new Map();
  const stepInteractions = new Map();
  const state = {
    fcp: null,
    lcp: null,
    cls: 0,
    longTasks: [],
    inpMs: null,
    stepInpMs: null,
    maxInteractionMs: null,
    interactionCount: 0,
    resetStep: () => {
      stepInteractions.clear();
      state.stepInpMs = null;
    },
    readInp: () => ({
      inpMs: calcInp(interactions),
      stepInpMs: calcInp(stepInteractions),
      maxInteractionMs: interactions.size ? Math.max(...interactions.values()) : null,
      interactionCount: interactions.size,
    }),
  };
  window.__PERF = state;
  let wv = 0;
  let ws = 0;
  let wp = 0;
  const o = (t, cb, extra) => {
    try {
      new PerformanceObserver(cb).observe({ type: t, buffered: true, ...extra });
    } catch {}
  };
  o("paint", (l) => {
    for (const e of l.getEntries()) {
      if (e.name === "first-contentful-paint" && state.fcp === null) state.fcp = e.startTime;
    }
  });
  o("largest-contentful-paint", (l) => {
    const es = l.getEntries();
    if (es.length) state.lcp = es[es.length - 1].startTime;
  });
  o("layout-shift", (l) => {
    for (const e of l.getEntries()) {
      if (e.hadRecentInput) continue;
      if (wv > 0 && e.startTime - wp < 1000 && e.startTime - ws < 5000) wv += e.value;
      else {
        wv = e.value;
        ws = e.startTime;
      }
      wp = e.startTime;
      if (wv > state.cls) state.cls = wv;
    }
  });
  o("longtask", (l) => {
    for (const e of l.getEntries()) state.longTasks.push({ start: e.startTime, duration: e.duration });
  });
  o("event", (l) => {
    for (const e of l.getEntries()) {
      if (!e.interactionId || e.interactionId <= 0) continue;
      const prev = interactions.get(e.interactionId) ?? 0;
      if (e.duration > prev) interactions.set(e.interactionId, e.duration);
      const prevStep = stepInteractions.get(e.interactionId) ?? 0;
      if (e.duration > prevStep) stepInteractions.set(e.interactionId, e.duration);
    }
    const read = state.readInp();
    state.inpMs = read.inpMs;
    state.stepInpMs = read.stepInpMs;
    state.maxInteractionMs = read.maxInteractionMs;
    state.interactionCount = read.interactionCount;
  }, { durationThreshold: 16 });
})();`;

const METRICS_EXPR = `(()=>{
  const nav = performance.getEntriesByType("navigation")[0];
  const p = window.__PERF || { fcp: null, lcp: null, cls: 0, longTasks: [], inpMs: null, stepInpMs: null, maxInteractionMs: null, interactionCount: 0 };
  const loadMs = nav && nav.loadEventEnd > 0 ? nav.loadEventEnd - nav.startTime : null;
  const ttfbMs = nav && nav.responseStart > 0 ? nav.responseStart - nav.startTime : null;
  const fcp = p.fcp ?? 0;
  const cutoff = (loadMs || 15000) + 1500;
  let tbtMs = 0;
  for (const t of p.longTasks) {
    if (t.start + t.duration > fcp && t.start < cutoff) tbtMs += Math.max(0, t.duration - 50);
  }
  const inp = p.readInp ? p.readInp() : { inpMs: p.inpMs, stepInpMs: p.stepInpMs, maxInteractionMs: p.maxInteractionMs, interactionCount: p.interactionCount };
  return {
    ttfbMs,
    fcpMs: p.fcp,
    lcpMs: p.lcp,
    loadMs,
    tbtMs,
    cls: p.cls,
    inpMs: inp.inpMs,
    stepInpMs: inp.stepInpMs,
    maxInteractionMs: inp.maxInteractionMs,
    interactionCount: inp.interactionCount,
    domNodes: document.querySelectorAll("*").length,
  };
})()`;

const flushFrames = (cdp, sid) =>
  evalVal(
    cdp,
    sid,
    "new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => r(true), 20))))",
    true,
  );

export const readPerf = async (cdp, sid) => {
  await flushFrames(cdp, sid);
  const m = await evalVal(cdp, sid, METRICS_EXPR);

  return {
    ttfbMs: round(m?.ttfbMs),
    fcpMs: round(m?.fcpMs),
    lcpMs: round(m?.lcpMs),
    loadMs: round(m?.loadMs),
    tbtMs: Math.round(m?.tbtMs ?? 0),
    cls: Number((m?.cls ?? 0).toFixed(4)),
    inpMs: round(m?.inpMs),
    stepInpMs: round(m?.stepInpMs),
    maxInteractionMs: round(m?.maxInteractionMs),
    interactionCount: m?.interactionCount ?? 0,
    domNodes: m?.domNodes ?? 0,
  };
};

export const resetStepPerf = (cdp, sid) =>
  evalVal(cdp, sid, "window.__PERF?.resetStep?.() ?? null");

export const measureOnce = (cdp, url, profile, cacheDisabled) =>
  withTab(cdp, async (sid) => {
    const t = createTracker(cdp, sid);
    const loaded = onLoadOnce(cdp, sid);
    await setupSession(cdp, sid, profile, cacheDisabled);
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: OBSERVER_SCRIPT }, sid);
    await cdp.send("Page.navigate", { url }, sid);
    const timedOut = await raceLoad(loaded);
    await sleep(1500);
    const m = await readPerf(cdp, sid);

    return {
      status: t.mainDoc.status,
      timedOut,
      cfCache: t.mainDoc.cfCache,
      serverTiming: t.mainDoc.serverTiming,
      ttfbMs: m.ttfbMs,
      fcpMs: m.fcpMs,
      lcpMs: m.lcpMs,
      tbtMs: m.tbtMs,
      loadMs: timedOut ? null : m.loadMs,
      cls: m.cls,
      inpMs: m.inpMs,
      domNodes: m.domNodes,
      totalBytes: t.totalBytes,
      bytesByType: t.bytesByType,
      reqCount: t.reqCount,
      cachedReqs: t.cachedReqs,
      failedReqs: t.failedReqs,
      consoleErrors: t.consoleErrors,
    };
  });

export const summarize = (target, profile, mode, trials) => ({
  ...target,
  profile: profile.id,
  mode,
  runs: trials.length,
  median: {
    cfCache: trials.map((t) => t.cfCache).join("/"),
    ttfbMs: round(median(trials.map((t) => t.ttfbMs))),
    fcpMs: round(median(trials.map((t) => t.fcpMs))),
    lcpMs: round(median(trials.map((t) => t.lcpMs))),
    tbtMs: medRound(trials, (t) => t.tbtMs),
    loadMs: round(median(trials.map((t) => t.loadMs))),
    cls: Number((median(trials.map((t) => t.cls)) ?? 0).toFixed(4)),
    inpMs: round(median(trials.map((t) => t.inpMs))),
    domNodes: medRound(trials, (t) => t.domNodes),
    totalKb: kb(median(trials.map((t) => t.totalBytes)) ?? 0),
    jsWireKb: kb(median(trials.map((t) => t.bytesByType.Script)) ?? 0),
    imgKb: kb(median(trials.map((t) => t.bytesByType.Image)) ?? 0),
    reqCount: medRound(trials, (t) => t.reqCount),
    cachedReqs: medRound(trials, (t) => t.cachedReqs),
    consoleErrors: medRound(trials, (t) => t.consoleErrors),
    failedReqs: medRound(trials, (t) => t.failedReqs),
  },
  trials,
});
