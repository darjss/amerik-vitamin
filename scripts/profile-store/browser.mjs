import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { freePort } from "./lab.mjs";
import { IMAGE_HOST, sleep } from "./shared.mjs";

const connect = async (url) => {
  const socket = new WebSocket(url);
  await new Promise((done, fail) => {
    socket.addEventListener("open", done, { once: true });
    socket.addEventListener("error", fail, { once: true });
  });

  const pending = new Map();
  const listeners = new Set();
  let nextId = 0;

  socket.addEventListener("message", (event) => {
    const message = JSON.parse(String(event.data));
    const waiter = pending.get(message.id);

    if (waiter) {
      pending.delete(message.id);

      if (message.error) waiter.fail(new Error(message.error.message));
      else waiter.done(message.result);
    } else for (const listener of listeners) listener(message);
  });

  return {
    listeners,
    close: () => socket.close(),
    send: (method, params = {}, sessionId) =>
      new Promise((done, fail) => {
        const id = ++nextId;
        pending.set(id, { done, fail });
        socket.send(JSON.stringify({ id, method, params, sessionId }));
      }),
  };
};

export const startChrome = async (work, imagePort) => {
  const path = [
    process.env.CHROME_PATH,
    "/usr/bin/google-chrome-stable",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ].find((candidate) => candidate && existsSync(candidate));

  if (!path) throw new Error("Set CHROME_PATH to a Chrome binary");

  const port = await freePort();

  const child = spawn(
    path,
    [
      ..."--headless=new --no-sandbox --disable-gpu --disable-dev-shm-usage --disable-background-networking --disable-extensions --disable-sync --no-first-run --ignore-certificate-errors about:blank".split(
        " ",
      ),
      `--host-resolver-rules=MAP ${IMAGE_HOST}:443 127.0.0.1:${imagePort}`,
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${join(work, "chrome")}`,
    ],
    { detached: true, stdio: "ignore" },
  );

  for (let attempt = 0; attempt < 80; attempt++) {
    const version = await fetch(`http://127.0.0.1:${port}/json/version`).then(
      (response) => response.json(),
      () => undefined,
    );

    if (version) return { child, cdp: await connect(version.webSocketDebuggerUrl) };

    await sleep(150);
  }

  process.kill(-child.pid);
  throw new Error("Chrome did not start");
};

export const openTab = async (cdp, run) => {
  const { browserContextId } = await cdp.send("Target.createBrowserContext");

  const { targetId } = await cdp.send("Target.createTarget", {
    url: "about:blank",
    browserContextId,
  });

  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const requests = new Map();
  const errors = [];
  const trace = [];
  let markTraced;
  const traced = new Promise((done) => (markTraced = done));
  let markLoaded = () => {};

  const handlers = {
    "Network.requestWillBeSent": (event) =>
      requests.set(event.requestId, {
        url: event.request.url,
        priority: event.request.initialPriority,
        start: event.timestamp,
        initiator: event.initiator.type,
        bytes: 0,
      }),
    "Network.responseReceived": (event) =>
      Object.assign(requests.get(event.requestId) ?? {}, { type: event.type }),
    "Network.loadingFinished": (event) =>
      Object.assign(requests.get(event.requestId) ?? {}, {
        end: event.timestamp,
        bytes: event.encodedDataLength,
      }),
    "Network.loadingFailed": (event) =>
      errors.push(`${requests.get(event.requestId)?.url}: ${event.errorText}`),
    "Runtime.exceptionThrown": (event) =>
      errors.push(event.exceptionDetails.exception?.description ?? event.exceptionDetails.text),
    "Page.loadEventFired": () => markLoaded(),
  };

  const listener = (message) => {
    if (message.method === "Tracing.dataCollected") trace.push(...message.params.value);

    if (message.method === "Tracing.tracingComplete") markTraced();

    if (message.sessionId === sessionId) handlers[message.method]?.(message.params);
  };

  cdp.listeners.add(listener);

  try {
    return await run({
      requests,
      errors,
      nextLoad: () => new Promise((done) => (markLoaded = done)),
      trace,
      traced,
      send: (method, params) => cdp.send(method, params, sessionId),
      evaluate: async (fn) =>
        (
          await cdp.send(
            "Runtime.evaluate",
            { expression: `(${fn})()`, returnByValue: true },
            sessionId,
          )
        ).result.value,
    });
  } finally {
    cdp.listeners.delete(listener);
    await cdp.send("Target.disposeBrowserContext", { browserContextId });
  }
};
