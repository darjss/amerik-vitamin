import { defineRule } from "vite-plus/lint/plugins";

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
        if (
          node.callee.type !== "MemberExpression" ||
          node.callee.property.type !== "Identifier" ||
          node.callee.property.name !== "insert"
        ) {
          return;
        }

        const firstArg = node.arguments[0];

        if (!firstArg) return;

        const isOutboxIdentifier = firstArg.type === "Identifier" && firstArg.name === "outbox";

        const isSchemaOutbox =
          firstArg.type === "MemberExpression" &&
          firstArg.property.type === "Identifier" &&
          firstArg.property.name === "outbox";

        if (isOutboxIdentifier || isSchemaOutbox) {
          context.report({ node, messageId: "directOutboxInsert" });
        }
      },
    };
  },
});
