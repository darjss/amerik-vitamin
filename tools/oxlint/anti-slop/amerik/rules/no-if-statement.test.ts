import { RuleTester } from "vite-plus/lint/plugins-dev";

import { noIfStatementRule } from "./no-if-statement.ts";

new RuleTester().run("no-if-statement", noIfStatementRule, {
  valid: [
    'const label = ready ? "yes" : "no";',
    'const value = Match.value(input).pipe(Match.when("a", () => 1), Match.orElse(() => 0));',
  ],
  invalid: [
    {
      code: "if (ready) { run(); }",
      errors: [{ messageId: "noIf" }],
    },
    {
      code: "if (ready) { a(); } else { b(); }",
      errors: [{ messageId: "noIf" }],
    },
  ],
});
