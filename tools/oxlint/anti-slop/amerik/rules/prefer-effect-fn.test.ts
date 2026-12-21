import { RuleTester } from "vite-plus/lint/plugins-dev";

import { preferEffectFnRule } from "./prefer-effect-fn.ts";

new RuleTester().run("prefer-effect-fn", preferEffectFnRule, {
  valid: [
    {
      code: 'export const placeOrder = Effect.fn("placeOrder")(function* (input) { return input; });',
      filename: "/repo/apps/api/src/orders.ts",
    },
    {
      code: "export const ping = Effect.gen(function* () { return 1; });",
      filename: "/repo/apps/api/src/health.ts",
    },
    {
      code: "export const helper = (x) => Effect.gen(function* () { return x; });",
      filename: "/repo/apps/api/src/orders.test.ts",
    },
  ],
  invalid: [
    {
      code: "export const placeOrder = (input) => Effect.gen(function* () { return input; });",
      filename: "/repo/apps/api/src/orders.ts",
      errors: [{ messageId: "preferEffectFn", data: { name: "placeOrder" } }],
    },
    {
      code: "export function cancelOrder(id) { return Effect.gen(function* () { return id; }); }",
      filename: "/repo/apps/api/src/orders.ts",
      errors: [{ messageId: "preferEffectFn", data: { name: "cancelOrder" } }],
    },
  ],
});
