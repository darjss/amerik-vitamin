import { RuleTester } from "vite-plus/lint/plugins-dev";

import { noCommentsRule } from "./no-comments.ts";

new RuleTester().run("no-comments", noCommentsRule, {
  valid: [
    { filename: "/repo/apps/api/src/index.ts", code: 'const url = "https://api.telegram.org";' },
    { filename: "/repo/apps/api/src/index.ts", code: 'const route = "/img/*";' },
    {
      filename: "/repo/apps/web/src/vite-env.d.ts",
      code: '/// <reference types="vite/client" />\n',
    },
  ],
  invalid: [
    {
      filename: "/repo/apps/api/src/index.ts",
      code: "// explain something\nconst x = 1;",
      errors: [{ messageId: "noComment" }],
    },
    {
      filename: "/repo/apps/api/src/index.ts",
      code: "/* block comment */\nconst x = 1;",
      errors: [{ messageId: "noComment" }],
    },
    {
      filename: "/repo/apps/api/src/index.ts",
      code: "/** JSDoc comment */\nexport const x = 1;",
      errors: [{ messageId: "noComment" }],
    },
    {
      filename: "/repo/apps/api/src/index.ts",
      code: '/// <reference types="vite/client" />\nconst x = 1;',
      errors: [{ messageId: "noComment" }],
    },
  ],
});
