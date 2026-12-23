import { openTab } from "./browser.mjs";
import { hotFunctions, mainThreadCosts, unusedBytes } from "./costs.mjs";
import { kb, PHONE, ROUTES, sleep } from "./shared.mjs";

const observe = () => {
  window.__vitals = { cls: 0, shifts: [], long: 0 };

  const watch = (type, handle) =>
    new PerformanceObserver((list) => list.getEntries().forEach(handle)).observe({
      type,
      buffered: true,
    });

  const describe = (element) =>
    element
      ? `${element.nodeName.toLowerCase()}${element.className ? `.${String(element.getAttribute("class")).split(" ").slice(0, 2).join(".")}` : ""}`
      : "removed element";

  const watchPhoneField = () => {
    const field = document.querySelector("input[type=tel]");

    if (field) window.__vitals.fieldShown ??= performance.now();

    if (field && !field.matches(":disabled")) window.__vitals.fieldUsable ??= performance.now();
    else requestAnimationFrame(watchPhoneField);
  };

  if (location.pathname === "/checkout") requestAnimationFrame(watchPhoneField);

  watch("largest-contentful-paint", (entry) => {
    window.__vitals.lcp = {
      at: entry.startTime,
      element: describe(entry.element),
      url: entry.url,
      text: entry.element?.textContent?.trim().slice(0, 40),
    };
  });
  watch("layout-shift", (entry) => {
    window.__vitals.cls += entry.hadRecentInput ? 0 : entry.value;
    window.__vitals.shifts.push({
      at: Math.round(entry.startTime),
      value: Number(entry.value.toFixed(4)),
      nodes: entry.sources.slice(0, 3).map((source) => describe(source.node)),
    });
  });
  watch("longtask", (entry) => {
    window.__vitals.long += Math.max(0, entry.duration - 50);
  });
};

const collect = () => {
  const [navigation] = performance.getEntriesByType("navigation");
  const paint = performance.getEntriesByName("first-contentful-paint")[0];
  const vitals = window.__vitals;

  const lcpResource = performance
    .getEntriesByType("resource")
    .find((entry) => entry.name === vitals.lcp?.url);

  const ttfb = navigation.responseStart;

  return {
    ttfb,
    fcp: paint?.startTime,
    lcp: vitals.lcp?.at,
    tbt: vitals.long,
    fieldShown: vitals.fieldShown,
    fieldUsable: vitals.fieldUsable,
    load: navigation.loadEventEnd,
    cls: Number(vitals.cls.toFixed(4)),
    shifts: vitals.shifts,
    lcpDetail: {
      element: vitals.lcp?.element,
      url: vitals.lcp?.url,
      text: vitals.lcp?.text,
      waitToRequest: lcpResource ? Math.round(lcpResource.requestStart - ttfb) : 0,
      download: lcpResource
        ? Math.round(lcpResource.responseEnd - lcpResource.requestStart)
        : undefined,
      waitToPaint: lcpResource
        ? Math.round((vitals.lcp?.at ?? 0) - lcpResource.responseEnd)
        : Math.round((vitals.lcp?.at ?? 0) - ttfb),
    },
    domNodes: document.querySelectorAll("*").length,
    images: [...document.images]
      .values()
      .filter((image) => image.currentSrc && image.complete && image.naturalWidth > 0)
      .map((image) => {
        const box = image.getBoundingClientRect();

        return {
          url: image.currentSrc,
          top: Math.round(box.top + scrollY),
          shown: Math.round(box.width),
          natural: Number(/width=(\d+)/u.exec(image.currentSrc)?.[1] ?? image.naturalWidth),
        };
      })
      .toArray(),
  };
};

const fillCart = async (tab, origin) => {
  await tab.send("Page.navigate", { url: origin + ROUTES.cat });

  for (let attempt = 0; attempt < 60; attempt++) {
    await sleep(250);

    const added = await tab.evaluate(() => {
      const buttons = [...document.querySelectorAll("button[data-cart-seed]")].slice(0, 3);
      buttons.forEach((button) => button.click());

      return (
        buttons.length === 3 &&
        Object.values(localStorage).some((value) => value.includes("quantity"))
      );
    });

    if (added) break;
  }

  await sleep(300);
  await tab.send("Network.clearBrowserCache");
  await tab.send("Page.navigate", { url: "about:blank" });
  await sleep(200);
  tab.requests.clear();
  tab.errors.length = 0;
};

const TRACE_CATEGORIES = ["devtools.timeline", "blink.user_timing"];

export const visit = (cdp, url, deep) =>
  openTab(cdp, async (tab) => {
    await Promise.all([
      tab.send("Page.enable"),
      tab.send("Network.enable"),
      tab.send("Runtime.enable"),
      tab.send("Performance.enable"),
    ]);

    if (url.endsWith(ROUTES.checkout)) await fillCart(tab, new URL(url).origin);

    const loaded = tab.nextLoad();

    await Promise.all([
      tab.send("Emulation.setDeviceMetricsOverride", {
        width: PHONE.width,
        height: PHONE.height,
        deviceScaleFactor: PHONE.dpr,
        mobile: true,
      }),
      tab.send("Emulation.setCPUThrottlingRate", { rate: PHONE.cpu }),
      tab.send("Network.emulateNetworkConditions", PHONE.network),
      tab.send("Page.addScriptToEvaluateOnNewDocument", { source: `(${String(observe)})()` }),
    ]);

    const scripts = new Map();

    if (deep) {
      await cdp.send("Tracing.start", {
        transferMode: "ReportEvents",
        traceConfig: { includedCategories: TRACE_CATEGORIES },
      });
      await tab.send("Profiler.enable");
      await tab.send("Profiler.startPreciseCoverage", { callCount: false, detailed: true });
      await tab.send("Profiler.start");
      await tab.send("DOM.enable");
      await tab.send("CSS.enable");
      await tab.send("CSS.startRuleUsageTracking");
    }

    await tab.send("Page.navigate", { url });
    await Promise.race([loaded, sleep(20000)]);
    await sleep(1200);

    const page = await tab.evaluate(collect);
    const { metrics } = await tab.send("Performance.getMetrics");
    const metric = (name) => metrics.find((entry) => entry.name === name)?.value ?? 0;
    const list = [...tab.requests.values()];
    const origin = Math.min(...list.map((request) => request.start));

    const waterfall = list
      .map((request) => ({
        url: request.url.replace(new URL(url).origin, ""),
        type: request.type,
        priority: request.priority,
        initiator: request.initiator,
        start: Math.round((request.start - origin) * 1000),
        end: request.end ? Math.round((request.end - origin) * 1000) : undefined,
        kb: kb(request.bytes),
      }))
      .toSorted((a, b) => a.start - b.start);

    const result = {
      ...page,
      errors: tab.errors,
      waterfall,
      totalKb: kb(list.reduce((sum, request) => sum + request.bytes, 0)),
      scriptMs: Math.round(metric("ScriptDuration") * 1000),
      layoutMs: Math.round((metric("LayoutDuration") + metric("RecalcStyleDuration")) * 1000),
    };

    if (!deep) return result;

    await cdp.send("Tracing.end");
    await tab.traced;
    const { profile } = await tab.send("Profiler.stop");
    const coverage = await tab.send("Profiler.takePreciseCoverage");
    const css = await tab.send("CSS.stopRuleUsageTracking");

    for (const entry of coverage.result.filter((script) => script.url.includes("/assets/"))) {
      const length = Math.max(
        ...entry.functions.flatMap((fn) => fn.ranges.map((range) => range.endOffset)),
      );

      scripts.set(entry.url.split("/").at(-1), {
        kb: kb(length),
        unusedKb: kb(unusedBytes(entry.functions, length)),
      });
    }

    return {
      ...result,
      hot: hotFunctions(profile),
      mainThread: mainThreadCosts(tab.trace),
      unusedJs: [...scripts]
        .map(([file, sizes]) => ({ file, ...sizes }))
        .toSorted((a, b) => b.unusedKb - a.unusedKb),
      usedCssKb: kb(
        css.ruleUsage
          .filter((rule) => rule.used)
          .reduce((sum, rule) => sum + rule.endOffset - rule.startOffset, 0),
      ),
    };
  });
