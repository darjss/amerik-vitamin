import { kb, median, PHONE } from "./shared.mjs";

const kbOf = (visitResult, type) =>
  visitResult.waterfall
    .filter((request) => request.type === type)
    .reduce((sum, request) => sum + request.kb, 0);

export const summarize = (visits) => ({
  fcp: median(visits.map((entry) => entry.fcp)),
  lcp: median(visits.map((entry) => entry.lcp)),
  lcpMin: Math.min(...visits.map((entry) => entry.lcp)),
  lcpMax: Math.max(...visits.map((entry) => entry.lcp)),
  fieldShown: median(visits.map((entry) => entry.fieldShown)),
  fieldUsable: median(visits.map((entry) => entry.fieldUsable)),
  tbt: median(visits.map((entry) => entry.tbt)),
  load: median(visits.map((entry) => entry.load)),
  cls: median(visits.map((entry) => entry.cls)),
  totalKb: median(visits.map((entry) => entry.totalKb)),
  htmlKb: median(visits.map((entry) => kbOf(entry, "Document"))),
  jsKb: median(visits.map((entry) => kbOf(entry, "Script"))),
  imageKb: median(visits.map((entry) => kbOf(entry, "Image"))),
  fontKb: median(visits.map((entry) => kbOf(entry, "Font"))),
  requests: median(visits.map((entry) => entry.waterfall.length)),
  scriptMs: median(visits.map((entry) => entry.scriptMs)),
  layoutMs: median(visits.map((entry) => entry.layoutMs)),
  errors: Math.max(...visits.map((entry) => entry.errors.length)),
});

export const findProblems = (deep) => {
  const sizes = new Map(deep.waterfall.map((request) => [request.url, request.kb]));
  const sizeOf = (url) => sizes.get(url) ?? sizes.get(new URL(url).pathname) ?? 0;
  const loaded = deep.images.map((image) => ({ ...image, kb: sizeOf(image.url) }));

  return {
    lcp: deep.lcpDetail,
    beforeLcpKb: kb(
      deep.waterfall
        .filter((request) => request.end !== undefined && request.end <= deep.lcp)
        .reduce((sum, request) => sum + request.kb * 1024, 0),
    ),
    offscreenImages: loaded
      .filter((image) => image.top > PHONE.height && image.kb > 0)
      .toSorted((a, b) => b.kb - a.kb),
    oversizedImages: loaded
      .filter((image) => image.kb > 3 && image.natural > image.shown * PHONE.dpr * 1.2)
      .toSorted((a, b) => b.kb - a.kb),
    heaviest: deep.waterfall.toSorted((a, b) => b.kb - a.kb).slice(0, 12),
    shifts: deep.shifts,
    unusedJs: deep.unusedJs.slice(0, 6),
    hot: deep.hot,
    mainThread: deep.mainThread,
    errors: deep.errors,
  };
};

export const printReport = (report) => {
  const columns =
    "fcp lcp fieldShown fieldUsable tbt load cls totalKb htmlKb jsKb imageKb fontKb requests scriptMs layoutMs errors".split(
      " ",
    );

  for (const [route, builds] of Object.entries(report.routes)) {
    console.log(`\n${route}`);
    console.table(
      Object.fromEntries(
        Object.entries(builds).map(([label, build]) => [
          label,
          Object.fromEntries(
            columns.map((column) => {
              const value = build.summary[column];

              return [column, column === "cls" ? value : Math.round(value)];
            }),
          ),
        ]),
      ),
    );

    for (const [label, { problems }] of Object.entries(builds)) {
      const short = (url) => url.replace(/^.*\/(?=[^/]+\/[^/]+$)/u, "");

      console.log(
        `${label} LCP: ${problems.lcp.element} ${short(problems.lcp.url ?? "") || problems.lcp.text} | wait to request ${problems.lcp.waitToRequest}ms, download ${problems.lcp.download ?? 0}ms, wait to paint ${problems.lcp.waitToPaint}ms | ${problems.beforeLcpKb} KB finished first`,
      );

      const rows = {
        offscreen: problems.offscreenImages.map((i) => `${short(i.url)} ${i.kb}KB@${i.top}px`),
        oversized: problems.oversizedImages.map((i) => `${short(i.url)} ${i.natural}>${i.shown}`),
        shifts: problems.shifts.map((s) => `${s.value}@${s.at}ms ${s.nodes.join("+")}`),
        "unused JS": problems.unusedJs.map((s) => `${s.file} ${s.unusedKb}/${s.kb}KB`),
        "main thread": problems.mainThread.costs.map((c) => `${c.name} ${c.ms}ms`),
        "slow layout": problems.mainThread.layouts.map(
          (l) => `${l.name} ${l.ms}ms@${l.at}ms ${l.nodes} nodes ${l.caller}`,
        ),
        "hot CPU": problems.hot.slice(0, 8).map((h) => `${h.name} ${h.ms}ms`),
        errors: problems.errors,
      };

      for (const [name, values] of Object.entries(rows))
        if (values.length > 0) console.log(`  ${name}: ${values.slice(0, 10).join(", ")}`);
    }
  }
};
