import {
  createTracker,
  delta,
  evalVal,
  onLoadOnce,
  raceLoad,
  setupSession,
  snap,
  tapWait,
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
} from "./config.mjs";
import { OBSERVER_SCRIPT, readPerf, resetStepPerf } from "./metrics.mjs";

export const runJourneyOnce = (cdp, profile, url = BETA_ORIGIN) =>
  withTab(
    cdp,
    async (sid) => {
      const t = createTracker(cdp, sid);
      const loaded = onLoadOnce(cdp, sid);
      await setupSession(cdp, sid, profile, false);
      await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: OBSERVER_SCRIPT }, sid);
      const start = now();
      const zero = { totalBytes: 0, scriptBytes: 0, reqCount: 0, cachedReqs: 0 };
      const steps = [];
      let perfReadMs = 0;

      const runStep = async (step, fn) => {
        if (steps.length > 0) await resetStepPerf(cdp, sid);
        const t0 = now();
        const before = steps.length === 0 ? zero : snap(t);
        const ok = await fn();
        const interactiveMs = Math.round(now() - t0);
        await waitQuiet(t);
        const durationMs = Math.round(now() - t0);
        const wire = delta(before, snap(t));
        const readStart = now();
        const perf = await readPerf(cdp, sid);
        perfReadMs += now() - readStart;
        steps.push({
          step,
          ok: Boolean(ok),
          interactiveMs,
          inpMs: perf.stepInpMs,
          durationMs,
          ...wire,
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
        tapWait(
          cdp,
          sid,
          profile,
          `const s=Array.from(document.querySelectorAll('article.product-card')).find(c=>c.querySelector('button[data-cart-seed]')||c.textContent.includes('+ Сагс'));const a=(s||document).querySelector('a[href^="/p/"]');return pointOf(a);`,
          PDP_READY,
        ),
      );

      await runStep("cart", () =>
        tapWait(
          cdp,
          sid,
          profile,
          `const add=Array.from(document.querySelectorAll('button')).find(b=>visible(b)&&b.textContent.includes('Сагс')&&!b.hasAttribute('data-bag'));return pointOf(add||document.querySelector('button[data-bag]'));`,
          `Boolean(document.querySelector('a[href="/checkout"]'))`,
        ),
      );

      await runStep("checkout", () =>
        tapWait(
          cdp,
          sid,
          profile,
          `const a=Array.from(document.querySelectorAll('a[href="/checkout"]')).find(visible);return pointOf(a);`,
          `location.pathname==='/checkout'&&!document.querySelector('[data-photo="gallery"]')&&Boolean(document.querySelector('main input[type="tel"]'))`,
        ),
      );

      const totalMs = Math.round(now() - start - perfReadMs);
      const finalPerf = await readPerf(cdp, sid);

      return {
        url,
        profile: profile.id,
        totalMs,
        interactiveTotalMs: steps.reduce((sum, step) => sum + step.interactiveMs, 0),
        inpMs: finalPerf.inpMs,
        maxInteractionMs: finalPerf.maxInteractionMs,
        interactionCount: finalPerf.interactionCount,
        tbtMs: finalPerf.tbtMs,
        cls: finalPerf.cls,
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

export const summarizeJourney = (profile, trials) => ({
  url: trials[0]?.url ?? BETA_ORIGIN,
  profile: profile.id,
  runs: trials.length,
  totalMs: medRound(trials, (t) => t.totalMs),
  interactiveTotalMs: medRound(trials, (t) => t.interactiveTotalMs),
  inpMs: medNullableRound(trials, (t) => t.inpMs),
  maxInteractionMs: medNullableRound(trials, (t) => t.maxInteractionMs),
  interactionCount: medRound(trials, (t) => t.interactionCount),
  tbtMs: medRound(trials, (t) => t.tbtMs),
  cls: medFixed(trials, (t) => t.cls, 4) ?? 0,
  totalWireKb: medFixed(trials, (t) => t.totalWireKb) ?? 0,
  totalReqs: medRound(trials, (t) => t.totalReqs),
  cachedReqs: medRound(trials, (t) => t.cachedReqs),
  consoleErrors: medRound(trials, (t) => t.consoleErrors),
  failedReqs: medRound(trials, (t) => t.failedReqs),
  steps: (trials[0]?.steps ?? []).map((step, i) => ({
    step: step.step,
    ok: trials.every((t) => t.steps[i]?.ok),
    interactiveMs: medRound(trials, (t) => t.steps[i]?.interactiveMs),
    inpMs: medNullableRound(trials, (t) => t.steps[i]?.inpMs),
    durationMs: medRound(trials, (t) => t.steps[i]?.durationMs),
    wireKb: medFixed(trials, (t) => t.steps[i]?.wireKb) ?? 0,
    scriptKb: medFixed(trials, (t) => t.steps[i]?.scriptKb) ?? 0,
    reqs: medRound(trials, (t) => t.steps[i]?.reqs),
    cachedReqs: medRound(trials, (t) => t.steps[i]?.cachedReqs),
  })),
  trials,
});
