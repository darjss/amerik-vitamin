import { RuleTester } from "vite-plus/lint/plugins-dev";

import { noUnscopedEffectPromiseRule } from "./no-unscoped-effect-promise.ts";

new RuleTester().run("no-unscoped-effect-promise", noUnscopedEffectPromiseRule, {
  valid: [
    {
      filename: "/repo/apps/api/src/http/crypto.ts",
      code: 'Effect.promise(() => crypto.subtle.digest("SHA-256", data));',
    },
    {
      filename: "/repo/apps/api/src/orders.ts",
      code: "Effect.tryPromise({ try: () => run(), catch: () => err });",
    },
  ],
  invalid: [
    {
      filename: "/repo/apps/api/src/orders.ts",
      code: 'Effect.promise(() => fetch("https://example.com"));',
      errors: [{ messageId: "unscopedEffectPromise" }],
    },
  ],
});
