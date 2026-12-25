import { defineRule } from "vite-plus/lint/plugins";

import { lastName, memberName } from "../shared/names.ts";

export const noDirectOutboxInsertRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Disallow direct .insert(outbox) outside packages/db/src/outbox.ts." },
    messages: {
      directOutboxInsert:
        "Do not insert into outbox directly. Call `notify(...)` from `@amerik/db`.",
    },
  },
  create(context) {
    const filename = context.filename.replaceAll("\\", "/");

    if (filename.endsWith("/packages/db/src/outbox.ts") || filename.endsWith(".test.ts")) return {};

    return {
      CallExpression(node) {
        const table = node.arguments[0];

        if (memberName(node.callee) === "insert" && table && lastName(table) === "outbox") {
          context.report({ node, messageId: "directOutboxInsert" });
        }
      },
    };
  },
});
