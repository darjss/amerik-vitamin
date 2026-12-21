import { defineRule } from "vite-plus/lint/plugins";

const TEST_FILE = /\.test\.[cm]?[jt]sx?$/iu;

/** Tests drive time with `TestClock` and coordinate async work with `Deferred`. */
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

        if (callee.type === "Identifier" && callee.name === "setTimeout") {
          context.report({ node, messageId: "noSleep", data: { name: "setTimeout" } });

          return;
        }

        if (callee.type !== "MemberExpression" || callee.property.type !== "Identifier") return;

        if (callee.object.type !== "Identifier") return;

        const target = `${callee.object.name}.${callee.property.name}`;

        if (target === "Date.now") {
          context.report({ node, messageId: "noWallClock" });
        } else if (target === "Bun.sleep" || target === "Effect.sleep") {
          context.report({ node, messageId: "noSleep", data: { name: target } });
        }
      },
      NewExpression(node) {
        if (
          node.callee.type === "Identifier" &&
          node.callee.name === "Date" &&
          node.arguments.length === 0
        ) {
          context.report({ node, messageId: "noWallClock" });
        }
      },
    };
  },
});
