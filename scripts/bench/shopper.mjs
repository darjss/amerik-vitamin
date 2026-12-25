import { randomUUID } from "node:crypto";

import {
  createTracker,
  delta,
  evalVal,
  onLoadOnce,
  raceLoad,
  setupSession,
  snap,
  tapFind,
  tapWait,
  typeChars,
  waitFor,
  waitQuiet,
  withTab,
} from "./cdp.mjs";
import {
  BETA_ORIGIN,
  PDP_READY,
  kb,
  medFixed,
  medNullableRound,
  medRound,
  now,
  sleep,
} from "./config.mjs";
import { OBSERVER_SCRIPT, readPerf } from "./metrics.mjs";

const SEARCH_QUERY = "магни";

const SCROLL_DISTANCE_PX = 2400;

const SCROLL_DURATION_MS = 1500;

const FRAME_BUDGET_MS = 1000 / 60;

const ALL_RESULTS_LINK = `dialog[open] a[href="/c/all?q=${encodeURIComponent(SEARCH_QUERY)}"]`;

const PAGE_TWO_READY = `location.pathname === '/c/all' && location.search.includes('page=2') && Boolean(document.querySelector('nav[aria-label="Хуудаслалт"] [aria-current="page"]')?.textContent.trim().startsWith('2 '))`;

const openHomeReady = async (cdp, sid, tracker, url) => {
  const loaded = onLoadOnce(cdp, sid);
  const nav = await cdp.send("Page.navigate", { url }, sid);
  const timedOut = await raceLoad(loaded);

  if (nav?.errorText || timedOut) return false;

  const ready = await waitFor(cdp, sid, `Boolean(document.querySelector('a[href^="/p/"]'))`, 15000);
  await waitQuiet(tracker);

  return ready;
};

const runAdLandingOnce = (cdp, profile, baseUrl = BETA_ORIGIN) =>
  withTab(
    cdp,
    async (sid) => {
      const t = createTracker(cdp, sid);
      const loaded = onLoadOnce(cdp, sid);
      await setupSession(cdp, sid, profile, true);
      await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: OBSERVER_SCRIPT }, sid);
      const token = randomUUID().slice(0, 12);
      const adUrl = `${baseUrl}?fbclid=bench_${token}&utm_source=fb&utm_medium=paid`;
      await cdp.send("Page.navigate", { url: adUrl }, sid);
      const timedOut = await raceLoad(loaded);
      await sleep(1500);
      const perf = await readPerf(cdp, sid);
      const timing = t.mainDoc.serverTiming;

      return {
        flow: "ad",
        url: adUrl,
        ok: !timedOut && t.mainDoc.status === 200,
        status: t.mainDoc.status,
        timedOut,
        cfCache: t.mainDoc.cfCache,
        storeCache: timing?.storeCache ?? null,
        storeSsrMs: timing?.storeSsrMs ?? null,
        apiFetchMs: timing?.apiFetchMs ?? null,
        apiSource: timing?.apiSource ?? null,
        serverTiming: timing?.raw ?? null,
        ttfbMs: perf.ttfbMs,
        fcpMs: perf.fcpMs,
        lcpMs: perf.lcpMs,
        tbtMs: perf.tbtMs,
        cls: perf.cls,
        inpMs: perf.inpMs,
        loadMs: timedOut ? null : perf.loadMs,
        wireKb: kb(t.totalBytes),
        reqs: t.reqCount,
        cachedReqs: t.cachedReqs,
        errs: t.consoleErrors,
        failedReqs: t.failedReqs,
      };
    },
    true,
  );

const runSearchOnce = (cdp, profile, baseUrl = BETA_ORIGIN) =>
  withTab(
    cdp,
    async (sid) => {
      const t = createTracker(cdp, sid);
      await setupSession(cdp, sid, profile, false);
      await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: OBSERVER_SCRIPT }, sid);
      const homeOk = await openHomeReady(cdp, sid, t, baseUrl);

      if (!homeOk) {
        return {
          flow: "search",
          query: SEARCH_QUERY,
          ok: false,
          searchMs: null,
          resultCount: 0,
          openResultMs: null,
          inpMs: null,
          cls: 0,
          tbtMs: 0,
          wireKb: kb(t.totalBytes),
          reqs: t.reqCount,
          errs: t.consoleErrors,
          failedReqs: t.failedReqs,
        };
      }

      const triggerFinder = profile.mobile
        ? `return pointOf(document.querySelector('[data-search-door]'));`
        : `const el=document.querySelector('header form[role="search"] input[type="search"]');return pointOf(el);`;

      const opened = await tapWait(
        cdp,
        sid,
        profile,
        triggerFinder,
        `Boolean(document.querySelector('dialog[open] input[type="search"]'))`,
        10000,
      );

      await evalVal(
        cdp,
        sid,
        `document.querySelector('dialog[open] input[type="search"]')?.focus()`,
      );
      await sleep(80);
      await typeChars(cdp, sid, SEARCH_QUERY, 40);
      const tSearch = now();

      const hasResults = opened
        ? await waitFor(
            cdp,
            sid,
            `Boolean(document.querySelector(${JSON.stringify(ALL_RESULTS_LINK)})) && document.querySelectorAll('dialog[open] a[href^="/p/"]').length > 0`,
            15000,
            25,
          )
        : false;

      const searchMs = hasResults ? Math.round(now() - tSearch) : null;

      const resultCount = hasResults
        ? ((await evalVal(
            cdp,
            sid,
            `document.querySelectorAll('dialog[open] a[href^="/p/"]').length`,
          )) ?? 0)
        : 0;

      const typedValue = await evalVal(
        cdp,
        sid,
        `document.querySelector('dialog[open] input[type="search"]')?.value ?? ""`,
      );

      const tOpen = now();

      const openedPdp = hasResults
        ? await tapWait(
            cdp,
            sid,
            profile,
            `return pointOf(document.querySelector('dialog[open] a[href^="/p/"]'));`,
            PDP_READY,
            15000,
          )
        : false;

      const openResultMs = openedPdp ? Math.round(now() - tOpen) : null;
      await waitQuiet(t);
      const perf = await readPerf(cdp, sid);

      return {
        flow: "search",
        query: SEARCH_QUERY,
        typedValue,
        ok: homeOk && opened && hasResults && resultCount > 0 && openedPdp,
        searchMs,
        resultCount,
        openResultMs,
        inpMs: perf.inpMs,
        maxInteractionMs: perf.maxInteractionMs,
        interactionCount: perf.interactionCount,
        cls: perf.cls,
        tbtMs: perf.tbtMs,
        wireKb: kb(t.totalBytes),
        reqs: t.reqCount,
        errs: t.consoleErrors,
        failedReqs: t.failedReqs,
      };
    },
    true,
  );

const runBrowseOnce = (cdp, profile, baseUrl = BETA_ORIGIN) =>
  withTab(
    cdp,
    async (sid) => {
      const t = createTracker(cdp, sid);
      const loaded = onLoadOnce(cdp, sid);
      await setupSession(cdp, sid, profile, false);
      await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: OBSERVER_SCRIPT }, sid);
      const shelfUrl = new URL("/c/all", baseUrl).href;
      const tShelf = now();
      await cdp.send("Page.navigate", { url: shelfUrl }, sid);
      const timedOut = await raceLoad(loaded);

      const shelfReady = timedOut
        ? false
        : await waitFor(cdp, sid, `document.querySelectorAll('article.product-card').length > 0`);

      const shelfMs = shelfReady ? Math.round(now() - tShelf) : null;

      const cardCount = shelfReady
        ? ((await evalVal(cdp, sid, `document.querySelectorAll('article.product-card').length`)) ??
          0)
        : 0;

      await waitQuiet(t);

      const tSort = now();

      const sortOk = shelfReady
        ? await tapWait(
            cdp,
            sid,
            profile,
            `return pointOf(document.querySelector('a[href*="sort=price"]'));`,
            `location.search.includes('sort=price') && Boolean(document.querySelector('a[href*="sort=price"][aria-current="page"]')) && document.querySelectorAll('article.product-card').length > 0`,
          )
        : false;

      const sortMs = sortOk ? Math.round(now() - tSort) : null;
      await waitQuiet(t);

      const tPage2 = now();

      const page2Ok = sortOk
        ? await tapWait(
            cdp,
            sid,
            profile,
            `return pointOf(document.querySelector('a[rel="next"]'));`,
            PAGE_TWO_READY,
          )
        : false;

      const page2Ms = page2Ok ? Math.round(now() - tPage2) : null;
      await waitQuiet(t);

      const tPdp = now();

      const pdpOk = page2Ok
        ? await tapWait(
            cdp,
            sid,
            profile,
            `return pointOf(document.querySelector('article.product-card a[href^="/p/"]'));`,
            PDP_READY,
          )
        : false;

      const pdpMs = pdpOk ? Math.round(now() - tPdp) : null;
      await waitQuiet(t);

      const beforeBack = snap(t);
      const tBack = now();

      const backOk = pdpOk
        ? (await evalVal(cdp, sid, `window.history.back()`),
          await waitFor(cdp, sid, PAGE_TWO_READY, 15000, 25))
        : false;

      const backMs = backOk ? Math.round(now() - tBack) : null;
      await waitQuiet(t);
      const backDelta = delta(beforeBack, snap(t));
      const perf = await readPerf(cdp, sid);

      return {
        flow: "browse",
        ok: shelfReady && cardCount > 0 && sortOk && page2Ok && pdpOk && backOk,
        shelfMs,
        cardCount,
        sortMs,
        page2Ms,
        pdpMs,
        backMs,
        backReqs: backDelta.reqs,
        backWireKb: backDelta.wireKb,
        inpMs: perf.inpMs,
        maxInteractionMs: perf.maxInteractionMs,
        interactionCount: perf.interactionCount,
        cls: perf.cls,
        tbtMs: perf.tbtMs,
        wireKb: kb(t.totalBytes),
        reqs: t.reqCount,
        errs: t.consoleErrors,
        failedReqs: t.failedReqs,
      };
    },
    true,
  );

const runMenuOnce = (cdp, profile, baseUrl = BETA_ORIGIN) =>
  withTab(
    cdp,
    async (sid) => {
      const t = createTracker(cdp, sid);
      await setupSession(cdp, sid, profile, false);
      await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: OBSERVER_SCRIPT }, sid);
      const homeOk = await openHomeReady(cdp, sid, t, baseUrl);

      const tMenu = now();

      const menuOpenOk = homeOk
        ? await tapWait(
            cdp,
            sid,
            profile,
            `return pointOf(document.querySelector('header button[aria-label="Цэс"]'));`,
            `Boolean(document.querySelector('dialog[open]')) && document.querySelectorAll('dialog[open] nav[aria-label="Юунд хэрэгтэй вэ?"] a[href^="/c/"]').length > 0`,
            15000,
          )
        : false;

      const menuOpenMs = menuOpenOk ? Math.round(now() - tMenu) : null;

      const goalInfo = menuOpenOk
        ? await evalVal(
            cdp,
            sid,
            `(()=>{const goals=Array.from(document.querySelectorAll('dialog[open] nav[aria-label="Юунд хэрэгтэй вэ?"] a[href^="/c/"]'));return{count:goals.length,href:goals[0]?.getAttribute('href')??null};})()`,
          )
        : { count: 0, href: null };

      await waitQuiet(t);

      const goalPath = goalInfo?.href ? new URL(goalInfo.href, baseUrl).pathname : null;
      const tNav = now();

      const goalTap =
        menuOpenOk && goalPath
          ? await tapFind(
              cdp,
              sid,
              profile,
              `const goals=Array.from(document.querySelectorAll('dialog[open] nav[aria-label="Юунд хэрэгтэй вэ?"] a[href^="/c/"]'));return pointOf(goals[0]);`,
            )
          : null;

      const goalNavOk = goalTap
        ? await waitFor(
            cdp,
            sid,
            `location.pathname === ${JSON.stringify(goalPath)} && Boolean(document.querySelector('main a[href^="' + ${JSON.stringify(goalPath)} + '?sort="]')) && document.querySelectorAll('main article.product-card').length > 0`,
            15000,
            25,
          )
        : false;

      const goalNavMs = goalNavOk ? Math.round(now() - tNav) : null;
      await waitQuiet(t);
      const perf = await readPerf(cdp, sid);

      return {
        flow: "menu",
        ok: homeOk && menuOpenOk && goalNavOk,
        menuOpenMs,
        goalCount: goalInfo?.count ?? 0,
        goalHref: goalInfo?.href ?? null,
        goalNavMs,
        inpMs: perf.inpMs,
        maxInteractionMs: perf.maxInteractionMs,
        interactionCount: perf.interactionCount,
        cls: perf.cls,
        tbtMs: perf.tbtMs,
        wireKb: kb(t.totalBytes),
        reqs: t.reqCount,
        errs: t.consoleErrors,
        failedReqs: t.failedReqs,
      };
    },
    true,
  );

const runScrollOnce = (cdp, profile, baseUrl = BETA_ORIGIN) =>
  withTab(
    cdp,
    async (sid) => {
      const t = createTracker(cdp, sid);
      await setupSession(cdp, sid, profile, false);
      await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: OBSERVER_SCRIPT }, sid);
      const homeOk = await openHomeReady(cdp, sid, t, baseUrl);

      if (!homeOk) {
        return {
          flow: "scroll",
          ok: false,
          scrolledPx: 0,
          durationMs: 0,
          frames: 0,
          avgFps: null,
          droppedFrames: 0,
          maxFrameMs: null,
          loafCount: null,
          loafMaxMs: null,
          loafTotalMs: null,
          inpMs: null,
          cls: 0,
          tbtMs: 0,
          wireKb: kb(t.totalBytes),
          reqs: t.reqCount,
          errs: t.consoleErrors,
          failedReqs: t.failedReqs,
        };
      }

      const scrollResult = await evalVal(
        cdp,
        sid,
        `new Promise((resolve) => {
          const lineup = document.querySelector(".pin.lineup");
          const journey = document.querySelector(".pin.journey");
          const startTarget = lineup ? Math.max(0, Math.round(lineup.getBoundingClientRect().top + window.scrollY - 80)) : 0;
          const endAnchor = journey ? Math.round(journey.getBoundingClientRect().bottom + window.scrollY - window.innerHeight) : startTarget + ${SCROLL_DISTANCE_PX};
          const distance = Math.max(${SCROLL_DISTANCE_PX}, Math.min(4800, endAnchor - startTarget));
          window.scrollTo({ top: startTarget, behavior: "instant" });
          const startY = window.scrollY;
          const loafSupported = typeof PerformanceObserver !== "undefined" && Array.isArray(PerformanceObserver.supportedEntryTypes) && PerformanceObserver.supportedEntryTypes.includes("long-animation-frame");
          const loafs = [];
          let loafObserver = null;
          if (loafSupported) {
            try {
              loafObserver = new PerformanceObserver((list) => {
                for (const entry of list.getEntries()) loafs.push(entry.duration);
              });
              loafObserver.observe({ type: "long-animation-frame", buffered: false });
            } catch {}
          }
          const duration = ${SCROLL_DURATION_MS};
          const deltas = [];
          let t0 = null;
          let last = null;
          let scrolled = 0;
          const step = (ts) => {
            if (t0 === null) {
              t0 = ts;
              last = ts;
              requestAnimationFrame(step);
              return;
            }
            const dt = ts - last;
            last = ts;
            deltas.push(dt);
            const elapsed = ts - t0;
            const progress = Math.min(1, elapsed / duration);
            const targetOffset = distance * progress;
            const dy = targetOffset - scrolled;
            scrolled += dy;
            window.scrollBy({ top: dy, behavior: "instant" });
            if (progress < 1) {
              requestAnimationFrame(step);
              return;
            }
            setTimeout(() => {
              if (loafObserver) loafObserver.disconnect();
              const totalMs = Math.max(1, deltas.reduce((a, b) => a + b, 0));
              const avgFps = Number(((deltas.length * 1000) / totalMs).toFixed(1));
              const droppedFrames = deltas.reduce((missed, d) => missed + Math.max(0, Math.round(d / ${FRAME_BUDGET_MS}) - 1), 0);
              const maxFrameMs = deltas.length ? Math.round(Math.max(...deltas)) : null;
              const loafCount = loafSupported && loafObserver ? loafs.length : null;
              const loafMaxMs = loafCount !== null ? (loafs.length ? Math.round(Math.max(...loafs)) : 0) : null;
              const loafTotalMs = loafCount !== null ? Math.round(loafs.reduce((a, b) => a + b, 0)) : null;
              resolve({
                hasLineup: Boolean(lineup),
                hasJourney: Boolean(journey),
                startY: Math.round(startY),
                endY: Math.round(window.scrollY),
                scrolledPx: Math.round(Math.max(0, window.scrollY - startY)),
                durationMs: Math.round(totalMs),
                frames: deltas.length,
                avgFps,
                droppedFrames,
                maxFrameMs,
                loafCount,
                loafMaxMs,
                loafTotalMs,
              });
            }, 80);
          };
          requestAnimationFrame(() => requestAnimationFrame(step));
        })`,
        true,
      );

      await waitQuiet(t);
      const perf = await readPerf(cdp, sid);

      return {
        flow: "scroll",
        ok: Boolean(scrollResult && scrollResult.frames > 0 && scrollResult.scrolledPx > 0),
        ...scrollResult,
        inpMs: perf.inpMs,
        cls: perf.cls,
        tbtMs: perf.tbtMs,
        wireKb: kb(t.totalBytes),
        reqs: t.reqCount,
        errs: t.consoleErrors,
        failedReqs: t.failedReqs,
      };
    },
    true,
  );

export const SHOPPER_RUNNERS = {
  ad: runAdLandingOnce,
  search: runSearchOnce,
  browse: runBrowseOnce,
  menu: runMenuOnce,
  scroll: runScrollOnce,
};

export const summarizeShopper = (profile, trialsByFlow) => {
  const out = {};

  if (trialsByFlow.ad?.length) {
    const trials = trialsByFlow.ad;
    out.ad = {
      runs: trials.length,
      ok: trials.every((t) => t.ok),
      cfCache: trials.map((t) => t.cfCache).join("/"),
      storeCache: trials.map((t) => t.storeCache ?? "none").join("/"),
      storeSsrMs: medNullableRound(trials, (t) => t.storeSsrMs),
      apiFetchMs: medNullableRound(trials, (t) => t.apiFetchMs),
      ttfbMs: medNullableRound(trials, (t) => t.ttfbMs),
      fcpMs: medNullableRound(trials, (t) => t.fcpMs),
      lcpMs: medNullableRound(trials, (t) => t.lcpMs),
      tbtMs: medRound(trials, (t) => t.tbtMs),
      cls: medFixed(trials, (t) => t.cls, 4) ?? 0,
      inpMs: medNullableRound(trials, (t) => t.inpMs),
      wireKb: medFixed(trials, (t) => t.wireKb) ?? 0,
      reqs: medRound(trials, (t) => t.reqs),
      errs: medRound(trials, (t) => t.errs),
      failedReqs: medRound(trials, (t) => t.failedReqs),
      serverTiming: trials[0]?.serverTiming ?? null,
      trials,
    };
  }

  if (trialsByFlow.search?.length) {
    const trials = trialsByFlow.search;
    out.search = {
      runs: trials.length,
      query: SEARCH_QUERY,
      ok: trials.every((t) => t.ok),
      searchMs: medNullableRound(trials, (t) => t.searchMs),
      resultCount: medRound(trials, (t) => t.resultCount),
      openResultMs: medNullableRound(trials, (t) => t.openResultMs),
      inpMs: medNullableRound(trials, (t) => t.inpMs),
      cls: medFixed(trials, (t) => t.cls, 4) ?? 0,
      tbtMs: medRound(trials, (t) => t.tbtMs),
      wireKb: medFixed(trials, (t) => t.wireKb) ?? 0,
      reqs: medRound(trials, (t) => t.reqs),
      errs: medRound(trials, (t) => t.errs),
      failedReqs: medRound(trials, (t) => t.failedReqs),
      trials,
    };
  }

  if (trialsByFlow.browse?.length) {
    const trials = trialsByFlow.browse;
    out.browse = {
      runs: trials.length,
      ok: trials.every((t) => t.ok),
      shelfMs: medNullableRound(trials, (t) => t.shelfMs),
      cardCount: medRound(trials, (t) => t.cardCount),
      sortMs: medNullableRound(trials, (t) => t.sortMs),
      page2Ms: medNullableRound(trials, (t) => t.page2Ms),
      pdpMs: medNullableRound(trials, (t) => t.pdpMs),
      backMs: medNullableRound(trials, (t) => t.backMs),
      backReqs: medRound(trials, (t) => t.backReqs),
      backWireKb: medFixed(trials, (t) => t.backWireKb) ?? 0,
      inpMs: medNullableRound(trials, (t) => t.inpMs),
      cls: medFixed(trials, (t) => t.cls, 4) ?? 0,
      tbtMs: medRound(trials, (t) => t.tbtMs),
      wireKb: medFixed(trials, (t) => t.wireKb) ?? 0,
      reqs: medRound(trials, (t) => t.reqs),
      errs: medRound(trials, (t) => t.errs),
      failedReqs: medRound(trials, (t) => t.failedReqs),
      trials,
    };
  }

  if (trialsByFlow.menu?.length) {
    const trials = trialsByFlow.menu;
    out.menu = {
      runs: trials.length,
      ok: trials.every((t) => t.ok),
      menuOpenMs: medNullableRound(trials, (t) => t.menuOpenMs),
      goalCount: medRound(trials, (t) => t.goalCount),
      goalHref: trials[0]?.goalHref ?? null,
      goalNavMs: medNullableRound(trials, (t) => t.goalNavMs),
      inpMs: medNullableRound(trials, (t) => t.inpMs),
      cls: medFixed(trials, (t) => t.cls, 4) ?? 0,
      tbtMs: medRound(trials, (t) => t.tbtMs),
      wireKb: medFixed(trials, (t) => t.wireKb) ?? 0,
      reqs: medRound(trials, (t) => t.reqs),
      errs: medRound(trials, (t) => t.errs),
      failedReqs: medRound(trials, (t) => t.failedReqs),
      trials,
    };
  }

  if (trialsByFlow.scroll?.length) {
    const trials = trialsByFlow.scroll;
    out.scroll = {
      runs: trials.length,
      ok: trials.every((t) => t.ok),
      hasLineup: trials.every((t) => t.hasLineup),
      hasJourney: trials.every((t) => t.hasJourney),
      scrolledPx: medRound(trials, (t) => t.scrolledPx),
      durationMs: medRound(trials, (t) => t.durationMs),
      frames: medRound(trials, (t) => t.frames),
      avgFps: medFixed(trials, (t) => t.avgFps),
      droppedFrames: medRound(trials, (t) => t.droppedFrames),
      maxFrameMs: medNullableRound(trials, (t) => t.maxFrameMs),
      loafCount: medNullableRound(trials, (t) => t.loafCount),
      loafMaxMs: medNullableRound(trials, (t) => t.loafMaxMs),
      loafTotalMs: medNullableRound(trials, (t) => t.loafTotalMs),
      inpMs: medNullableRound(trials, (t) => t.inpMs),
      cls: medFixed(trials, (t) => t.cls, 4) ?? 0,
      tbtMs: medRound(trials, (t) => t.tbtMs),
      wireKb: medFixed(trials, (t) => t.wireKb) ?? 0,
      reqs: medRound(trials, (t) => t.reqs),
      errs: medRound(trials, (t) => t.errs),
      failedReqs: medRound(trials, (t) => t.failedReqs),
      trials,
    };
  }

  return { profile: profile.id, ...out };
};
