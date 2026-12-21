import { RuleTester } from "vite-plus/lint/plugins-dev";

import { noDirectOutboxInsertRule } from "./no-direct-outbox-insert.ts";

new RuleTester().run("no-direct-outbox-insert", noDirectOutboxInsertRule, {
  valid: [
    { filename: "/repo/packages/db/src/outbox.ts", code: "db.insert(outbox).values({});" },
    { filename: "/repo/packages/db/src/schema-v22.test.ts", code: "db.insert(outbox).values({});" },
    { filename: "/repo/apps/api/src/orders.ts", code: 'notify("order_placed", "text");' },
    { filename: "/repo/packages/db/src/orders.ts", code: "db.insert(orders).values({});" },
  ],
  invalid: [
    {
      filename: "/repo/apps/api/src/orders.ts",
      code: "db.insert(outbox).values({});",
      errors: [{ messageId: "directOutboxInsert" }],
    },
    {
      filename: "/repo/packages/db/src/orders.ts",
      code: "db.insert(schema.outbox).values({});",
      errors: [{ messageId: "directOutboxInsert" }],
    },
  ],
});
