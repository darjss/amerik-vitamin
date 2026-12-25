import { PROFILES, fmtMs, fmtOptMs } from "./config.mjs";

const printShopper = (shopper) => {
  console.log("\n[shopper]");

  if (shopper.ad) {
    const a = shopper.ad;
    console.table([
      {
        flow: "ad",
        ok: a.ok,
        cf: a.cfCache,
        cache: a.storeCache,
        ssr: fmtOptMs(a.storeSsrMs),
        ttfb: fmtMs(a.ttfbMs),
        fcp: fmtMs(a.fcpMs),
        lcp: fmtMs(a.lcpMs),
        tbt: `${a.tbtMs}ms`,
        cls: a.cls,
        wireKb: `${a.wireKb}KB`,
        reqs: a.reqs,
        errs: a.errs,
      },
    ]);
  }

  if (shopper.search) {
    const s = shopper.search;
    console.table([
      {
        flow: "search",
        query: s.query,
        ok: s.ok,
        search: fmtMs(s.searchMs),
        results: s.resultCount,
        openResult: fmtMs(s.openResultMs),
        inp: fmtOptMs(s.inpMs),
        cls: s.cls,
        tbt: `${s.tbtMs}ms`,
        errs: s.errs,
      },
    ]);
  }

  if (shopper.browse) {
    const r = shopper.browse;
    console.table([
      {
        flow: "browse",
        ok: r.ok,
        shelf: fmtMs(r.shelfMs),
        cards: r.cardCount,
        sort: fmtMs(r.sortMs),
        page2: fmtMs(r.page2Ms),
        pdp: fmtMs(r.pdpMs),
        back: fmtMs(r.backMs),
        backReqs: r.backReqs,
        inp: fmtOptMs(r.inpMs),
        cls: r.cls,
        tbt: `${r.tbtMs}ms`,
        errs: r.errs,
      },
    ]);
  }

  if (shopper.menu) {
    const m = shopper.menu;
    console.table([
      {
        flow: "menu",
        ok: m.ok,
        open: fmtMs(m.menuOpenMs),
        goals: m.goalCount,
        goal: m.goalHref ?? "-",
        nav: fmtMs(m.goalNavMs),
        inp: fmtOptMs(m.inpMs),
        cls: m.cls,
        tbt: `${m.tbtMs}ms`,
        errs: m.errs,
      },
    ]);
  }

  if (shopper.scroll) {
    const sc = shopper.scroll;
    console.table([
      {
        flow: "scroll",
        ok: sc.ok,
        px: sc.scrolledPx,
        frames: sc.frames,
        avgFps: sc.avgFps ?? "-",
        dropped: sc.droppedFrames,
        maxFrame: fmtOptMs(sc.maxFrameMs),
        loafs: sc.loafCount ?? "n/a",
        loafMax: fmtOptMs(sc.loafMaxMs),
        cls: sc.cls,
        tbt: `${sc.tbtMs}ms`,
        errs: sc.errs,
      },
    ]);
  }
};

export const printTable = (report) => {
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
        `\n[journey] interactive=${j.interactiveTotalMs}ms total=${j.totalMs}ms inp=${fmtOptMs(j.inpMs)} tbt=${j.tbtMs}ms cls=${j.cls} wire=${j.totalWireKb}KB reqs=${j.totalReqs} cached=${j.cachedReqs} errs=${j.consoleErrors}`,
      );
      console.table(j.steps);
    }

    if (b.shopper) printShopper(b.shopper);
  }
};
