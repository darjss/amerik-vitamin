import { RuleTester } from "vite-plus/lint/plugins-dev";

import { preferCatchTagsRule } from "./prefer-catch-tags.ts";

new RuleTester().run("prefer-catch-tags", preferCatchTagsRule, {
  valid: [
    "eff.pipe(Effect.catchTags({ NotFound: () => Effect.succeed(null) }));",
    'eff.pipe(Effect.catchTag("NotFound", () => Effect.succeed(null)));',
    "promise.catch((error) => logError(error));",
  ],
  invalid: [
    {
      code: "eff.pipe(Effect.catchAll(() => Effect.succeed(null)));",
      errors: [{ messageId: "preferCatchTags", data: { name: "catchAll" } }],
    },
    {
      code: "eff.pipe(Effect.catch(() => Effect.succeed(null)));",
      errors: [{ messageId: "preferCatchTags", data: { name: "catch" } }],
    },
    {
      code: "fetchCount().catch(() => 0);",
      errors: [{ messageId: "swallowedPromiseCatch" }],
    },
    {
      code: "fetchRows().catch(() => []);",
      errors: [{ messageId: "swallowedPromiseCatch" }],
    },
  ],
});
