import { defineRule } from "vite-plus/lint/plugins";

import { dottedName, readsCurrentDate } from "../shared/names.ts";

export const oneClockRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Disallow Date.now() and new Date() without arguments." },
    messages: {
      wallClock:
        "Read the time from Effect: `DateTime.now` or `Clock.currentTimeMillis`. `new Date(value)` is fine.",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        if (dottedName(node.callee) === "Date.now") {
          context.report({ node, messageId: "wallClock" });
        }
      },
      NewExpression(node) {
        if (readsCurrentDate(node)) context.report({ node, messageId: "wallClock" });
      },
    };
  },
});
