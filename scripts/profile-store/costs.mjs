export const unusedBytes = (functions, length) => {
  const used = new Uint8Array(length);

  const ranges = functions
    .flatMap((entry) => entry.ranges)
    .toSorted((a, b) => b.endOffset - b.startOffset - (a.endOffset - a.startOffset));

  for (const range of ranges)
    used.fill(range.count > 0 ? 1 : 0, range.startOffset, range.endOffset);

  return used.reduce((sum, value) => sum + (value === 0 ? 1 : 0), 0);
};

export const hotFunctions = (profile) => {
  const self = new Map();
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]));

  profile.samples.forEach((id, index) => {
    const { callFrame } = nodes.get(id);

    if (callFrame.functionName === "(idle)") return;
    const file = callFrame.url.split("/").at(-1);

    const name = callFrame.url
      ? `${callFrame.functionName || "(anonymous)"} ${file}:${callFrame.columnNumber}`
      : callFrame.functionName;

    self.set(name, (self.get(name) ?? 0) + (profile.timeDeltas[index] ?? 0) / 1000);
  });

  return [...self]
    .toSorted((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([name, ms]) => ({ name, ms: Math.round(ms) }));
};

export const mainThreadCosts = (events) => {
  const busy = (thread) =>
    events
      .filter((event) => event.ph === "X" && event.tid === thread.tid && event.pid === thread.pid)
      .reduce((sum, event) => sum + event.dur, 0);

  const main = events
    .filter((event) => event.name === "thread_name" && event.args.name === "CrRendererMain")
    .toSorted((a, b) => busy(b) - busy(a))[0];

  const slices = events
    .filter((event) => event.ph === "X" && event.tid === main?.tid && event.pid === main?.pid)
    .toSorted((a, b) => a.ts - b.ts || b.dur - a.dur);

  const self = new Map();
  const stack = [];

  for (const slice of slices) {
    while (stack.length > 0 && stack.at(-1).end <= slice.ts) stack.pop();
    const parent = stack.at(-1);

    if (parent) self.set(parent.name, (self.get(parent.name) ?? 0) - slice.dur);

    self.set(slice.name, (self.get(slice.name) ?? 0) + slice.dur);
    stack.push({ name: slice.name, end: slice.ts + slice.dur });
  }

  return {
    costs: [...self]
      .filter(([name]) => !name.includes("RunTask"))
      .toSorted((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([name, us]) => ({ name, ms: Math.round(us / 1000) })),
    layouts: slices
      .filter((slice) => ["Layout", "UpdateLayoutTree"].includes(slice.name) && slice.dur > 20000)
      .map((slice) => ({
        name: slice.name,
        at: Math.round((slice.ts - slices[0].ts) / 1000),
        ms: Math.round(slice.dur / 1000),
        nodes: slice.args.elementCount ?? slice.args.beginData?.dirtyObjects,
        caller: (slice.args.beginData?.stackTrace ?? [])
          .slice(0, 2)
          .map((frame) => `${frame.functionName}:${frame.columnNumber}`)
          .join("<"),
      })),
  };
};
