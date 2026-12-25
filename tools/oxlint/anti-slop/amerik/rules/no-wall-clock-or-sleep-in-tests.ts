import { defineRule } from "vite-plus/lint/plugins";

import { dottedName, readsCurrentDate } from "../shared/names.ts";

const SLEEPS = new Set(["setTimeout", "Bun.sleep", "Effect.sleep"]);

const TEST_FILE = /\.test\.[cm]?[jt]sx?$/iu;

export const noWallClockOrSleepInTestsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow Date.now(), new Date(), setTimeout, Bun.sleep, and Effect.sleep in test files.",
    },
    messages: {
      noWallClock:
        "Use `TestClock` instead of wall-clock time in tests so assertions stay deterministic.",
      noSleep:
        "Do not sleep in tests (`{{name}}`). Drive time with `TestClock.adjust` and coordinate with `Deferred`.",
    },
  },
  create(context) {
    const file = context.filename.replaceAll("\\", "/");

    if (!TEST_FILE.test(file)) return {};

    return {
      CallExpression(node) {
        const { callee } = node;

        const name = callee.type === "Identifier" ? callee.name : dottedName(callee);

        if (name === "Date.now") {
          context.report({ node, messageId: "noWallClock" });
        } else if (name !== undefined && SLEEPS.has(name)) {
          context.report({ node, messageId: "noSleep", data: { name } });
        }
      },
      NewExpression(node) {
        if (readsCurrentDate(node)) context.report({ node, messageId: "noWallClock" });
      },
    };
  },
});
