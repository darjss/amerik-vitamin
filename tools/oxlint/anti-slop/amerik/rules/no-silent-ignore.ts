import { defineRule } from "vite-plus/lint/plugins";

import type { ESTree } from "vite-plus/lint/plugins";

import { dottedName, keyName } from "../shared/names.ts";

const IGNORES = new Set(["Effect.ignore", "Effect.ignoreCause"]);

const isOff = (value: ESTree.Node) =>
  (value.type === "Literal" && value.value === false) ||
  (value.type === "Identifier" && value.name === "undefined");

const logsFailure = (argument: ESTree.Node) =>
  argument.type === "ObjectExpression" &&
  argument.properties.some(
    (property) =>
      property.type === "Property" && keyName(property.key) === "log" && !isOff(property.value),
  );

export const noSilentIgnoreRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Require `{ log: true }` on Effect.ignore and Effect.ignoreCause." },
    messages: {
      silentIgnore:
        "Pass `{ log: true }` (or a severity) so the dropped failure reaches the logs, or handle it.",
    },
  },
  create(context) {
    return {
      MemberExpression(node) {
        const name = dottedName(node);

        if (name === undefined || !IGNORES.has(name)) return;

        const { parent } = node;

        if (
          parent.type === "CallExpression" &&
          parent.callee === node &&
          parent.arguments.some(logsFailure)
        ) {
          return;
        }

        context.report({ node, messageId: "silentIgnore" });
      },
    };
  },
});
