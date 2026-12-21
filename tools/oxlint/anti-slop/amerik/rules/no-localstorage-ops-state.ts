import { defineRule } from "vite-plus/lint/plugins";

import type { ESTree } from "vite-plus/lint/plugins";

const STORAGES = new Set(["localStorage", "sessionStorage"]);

const STORAGE_METHODS = new Set(["getItem", "setItem", "removeItem"]);

const OPS_STATE_KEY =
  /(?:^|[^a-zA-Z0-9])(?:pack|packing|pick|picked|tick|ticks|bag|bags|order|orders|stock|inventory|dispatch|courier|queue|payment|payments|shortage|batch|tu)(?:[^a-zA-Z0-9]|$)/iu;

const extractKeyText = (node: ESTree.Node | undefined): string | undefined => {
  if (!node) return undefined;

  if (node.type === "Literal") return node.raw ?? undefined;

  if (node.type === "TemplateLiteral") {
    return node.quasis.map((quasi) => quasi.value.cooked ?? quasi.value.raw).join(" ");
  }

  if (node.type === "Identifier") return node.name;

  return undefined;
};

/** Operational state belongs in Postgres so multiple devices stay in sync. */
export const noLocalStorageOpsStateRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow storing operational state (packing, bags, orders, stock, dispatch, courier, queue, payment) in localStorage or sessionStorage.",
    },
    messages: {
      opsStateInStorage:
        'Do not store operational state ("{{key}}") in browser storage. Persist it in Postgres so every device stays in sync.',
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const { callee } = node;

        if (callee.type !== "MemberExpression") return;

        const target =
          callee.object.type === "Identifier"
            ? callee.object.name
            : callee.object.type === "MemberExpression" &&
                callee.object.object.type === "Identifier" &&
                callee.object.object.name === "window" &&
                callee.object.property.type === "Identifier"
              ? callee.object.property.name
              : undefined;

        if (target === undefined || !STORAGES.has(target)) return;

        if (callee.property.type !== "Identifier" || !STORAGE_METHODS.has(callee.property.name)) {
          return;
        }

        const key = extractKeyText(node.arguments[0]);

        if (key !== undefined && OPS_STATE_KEY.test(key)) {
          context.report({
            node,
            messageId: "opsStateInStorage",
            data: { key },
          });
        }
      },
    };
  },
});
