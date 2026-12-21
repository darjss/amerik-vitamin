import { RuleTester } from "vite-plus/lint/plugins-dev";

import { noWallClockOrSleepInTestsRule } from "./no-wall-clock-or-sleep-in-tests.ts";

new RuleTester().run("no-wall-clock-or-sleep-in-tests", noWallClockOrSleepInTestsRule, {
  valid: [
    {
      code: "const now = new Date('2026-01-01T00:00:00Z');",
      filename: "/repo/apps/api/src/orders.test.ts",
    },
    {
      code: "yield* TestClock.adjust('5 seconds');",
      filename: "/repo/apps/api/src/orders.test.ts",
    },
    {
      code: "Effect.sleep('1 second');",
      filename: "/repo/apps/api/src/orders.ts",
    },
  ],
  invalid: [
    {
      code: "const now = Date.now();",
      filename: "/repo/apps/api/src/orders.test.ts",
      errors: [{ messageId: "noWallClock" }],
    },
    {
      code: "const now = new Date();",
      filename: "/repo/apps/api/src/orders.test.ts",
      errors: [{ messageId: "noWallClock" }],
    },
    {
      code: "setTimeout(() => done(), 100);",
      filename: "/repo/apps/api/src/orders.test.ts",
      errors: [{ messageId: "noSleep" }],
    },
    {
      code: "await Bun.sleep(100);",
      filename: "/repo/apps/api/src/orders.test.ts",
      errors: [{ messageId: "noSleep" }],
    },
    {
      code: "yield* Effect.sleep('1 second');",
      filename: "/repo/apps/api/src/orders.test.ts",
      errors: [{ messageId: "noSleep" }],
    },
  ],
});
