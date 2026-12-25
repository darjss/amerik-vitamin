import { kb, now, sleep } from "./config.mjs";

export class CdpClient {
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

    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }

  close() {
    this.ws.close();
  }
}

export const waitForDevTools = async (port) => {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);

      if (r.ok) return await r.json();
    } catch {}

    await sleep(150);
  }

  throw new Error(`Chrome DevTools did not start on port ${port}`);
};

export const setupSession = async (cdp, sid, p, cacheDisabled) => {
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

const parseServerTiming = (raw) => {
  if (!raw) return null;

  const entries = raw
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [name, ...params] = part.split(";").map((s) => s.trim());
      const entry = { name };

      for (const param of params) {
        const eq = param.indexOf("=");

        if (eq > 0) {
          const key = param.slice(0, eq).trim().toLowerCase();

          const val = param
            .slice(eq + 1)
            .trim()
            .replace(/^"|"$/gu, "");

          entry[key] = key === "dur" ? Number(val) : val;
        }
      }

      return entry;
    });

  const find = (name) => entries.find((entry) => entry.name === name);
  const cache = find("store-cache");
  const ssr = find("store-ssr");
  const api = find("api-fetch");

  return {
    raw,
    storeCache: cache?.desc ?? (Number.isFinite(cache?.dur) ? `${cache.dur}ms` : null),
    storeSsrMs: Number.isFinite(ssr?.dur) ? Number(ssr.dur.toFixed(1)) : null,
    apiFetchMs: Number.isFinite(api?.dur) ? Number(api.dur.toFixed(1)) : null,
    apiSource: api?.desc ?? null,
    entries,
  };
};

export const createTracker = (cdp, sid) => {
  const s = {
    reqMeta: new Map(),
    mainDoc: { status: 0, cfCache: "none", serverTiming: null },
    bytesByType: { Document: 0, Script: 0, Stylesheet: 0, Image: 0, Font: 0, Other: 0 },
    totalBytes: 0,
    reqCount: 0,
    cachedReqs: 0,
    failedReqs: 0,
    consoleErrors: 0,
    inFlight: new Set(),
    lastNet: now(),
  };

  const onOwn = (method, fn) => cdp.on(method, (p, id) => id === sid && fn(p));

  onOwn("Network.requestWillBeSent", (p) => {
    s.inFlight.add(p.requestId);
    s.lastNet = now();
  });

  onOwn("Network.responseReceived", (p) => {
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
        serverTiming: parseServerTiming(h["server-timing"] || ""),
      };
    }
  });

  onOwn("Network.loadingFinished", (p) => {
    s.inFlight.delete(p.requestId);
    s.lastNet = now();
    s.reqCount += 1;
    const meta = s.reqMeta.get(p.requestId);
    const size = p.encodedDataLength || 0;
    s.totalBytes += size;

    if (meta?.fromCache) s.cachedReqs += 1;
    s.bytesByType[meta && s.bytesByType[meta.type] !== undefined ? meta.type : "Other"] += size;
  });

  onOwn("Network.loadingFailed", (p) => {
    s.inFlight.delete(p.requestId);
    s.lastNet = now();

    if (!p.canceled) s.failedReqs += 1;
  });

  onOwn("Runtime.exceptionThrown", () => {
    s.consoleErrors += 1;
  });

  return s;
};

export const snap = ({ totalBytes, bytesByType, reqCount, cachedReqs }) => ({
  totalBytes,
  scriptBytes: bytesByType.Script,
  reqCount,
  cachedReqs,
});

export const delta = (a, b) => ({
  wireKb: kb(b.totalBytes - a.totalBytes),
  scriptKb: kb(b.scriptBytes - a.scriptBytes),
  reqs: b.reqCount - a.reqCount,
  cachedReqs: b.cachedReqs - a.cachedReqs,
});

export const evalVal = async (cdp, sid, expression, awaitPromise = false) =>
  (await cdp.send("Runtime.evaluate", { returnByValue: true, expression, awaitPromise }, sid))
    .result?.value;

export const onLoadOnce = (cdp, sid) =>
  new Promise((res) => cdp.on("Page.loadEventFired", (_p, id) => id === sid && res()));

export const waitFor = async (cdp, sid, expr, timeoutMs = 15000, pollMs = 80) => {
  for (const end = now() + timeoutMs; now() < end; await sleep(pollMs))
    if (await evalVal(cdp, sid, expr)) return true;

  return false;
};

export const waitQuiet = async (s, quietMs = 450, timeoutMs = 5000) => {
  for (const end = now() + timeoutMs; now() < end; await sleep(80))
    if (s.inFlight.size === 0 && now() - s.lastNet >= quietMs) return;
};

export const raceLoad = async (loaded, timeoutMs = 25000) => {
  let timer;

  const timeout = new Promise((r) => {
    timer = setTimeout(() => r(true), timeoutMs);
  });

  const timedOut = await Promise.race([loaded.then(() => false), timeout]);
  clearTimeout(timer);

  return timedOut;
};

export const withTab = async (cdp, fn, isolateContext = false) => {
  const browserContextId = isolateContext
    ? (await cdp.send("Target.createBrowserContext", { disposeOnDetach: true })).browserContextId
    : undefined;

  const { targetId } = await cdp.send("Target.createTarget", {
    url: "about:blank",
    browserContextId,
  });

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

const FIND_POINT = `const visible=el=>{if(!el)return false;const r=el.getBoundingClientRect();const cs=getComputedStyle(el);return r.width>0&&r.height>0&&cs.visibility!=='hidden'&&cs.display!=='none';};const pointOf=el=>{if(!visible(el))return null;el.scrollIntoView({block:'center',inline:'center',behavior:'instant'});const r=el.getBoundingClientRect();return r.width>0&&r.height>0?{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}:null;};`;

const dispatchTap = async (cdp, sid, profile, { x, y }) => {
  const send = (method, params) => cdp.send(method, params, sid);

  const steps = profile.mobile
    ? [
        ["Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }],
        ["Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }],
      ]
    : [
        ["Input.dispatchMouseEvent", { type: "mouseMoved", x, y }],
        ["Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 }],
        [
          "Input.dispatchMouseEvent",
          { type: "mouseReleased", x, y, button: "left", clickCount: 1 },
        ],
      ];

  for (const [i, [method, params]] of steps.entries()) {
    if (i > 0) await sleep(20);
    await send(method, params);
  }
};

const settlePoint = async (cdp, sid, findBody) => {
  const settleScript = `new Promise((resolve) => {
    ${FIND_POINT}
    const find = () => { ${findBody} };
    const initial = find();
    if (!initial) return resolve(null);
    let last = initial;
    let same = 0;
    let tries = 0;
    const tick = () => {
      tries += 1;
      const cur = find();
      if (!cur) return resolve(null);
      if (Math.abs(cur.y - last.y) <= 2 && Math.abs(cur.x - last.x) <= 2) same += 1;
      else same = 0;
      last = cur;
      if (same >= 2 || tries >= 10) return resolve(cur);
      setTimeout(() => requestAnimationFrame(tick), 60);
    };
    requestAnimationFrame(() => requestAnimationFrame(tick));
  })`;

  return evalVal(cdp, sid, settleScript, true);
};

export const tapFind = async (cdp, sid, profile, findBody) => {
  const pt = await settlePoint(cdp, sid, findBody);

  if (!pt) return null;
  await dispatchTap(cdp, sid, profile, pt);

  return pt;
};

export const tapWait = async (cdp, sid, profile, findBody, readyJs, timeoutMs = 15000) => {
  const tapped = await tapFind(cdp, sid, profile, findBody);

  if (!tapped) return false;

  return waitFor(cdp, sid, readyJs, timeoutMs);
};

export const typeChars = async (cdp, sid, text, delayMs = 40) => {
  for (const ch of text) {
    await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: ch }, sid);
    await cdp.send("Input.insertText", { text: ch }, sid);
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: ch }, sid);

    if (delayMs > 0) await sleep(delayMs);
  }
};
