import { defineRule } from "vite-plus/lint/plugins";

import type { ESTree } from "vite-plus/lint/plugins";

import { keyName, lastName, memberName } from "../shared/names.ts";

const PUBLIC_ROUTES = new Set([
  "health",
  "storeConfig",
  "subscribeRestockWaitlist",
  "logStoreSearch",
  "listStoreCatalog",
  "getStoreProduct",
  "searchStoreProducts",
  "readBasket",
  "placeStoreOrder",
  "resolvePaymentLink",
  "resolveOrderTracking",
  "findOrder",
  "createQPayForLink",
]);

const GUARD_NAMES = new Set([
  "withActor",
  "withRole",
  "withPermission",
  "requireRole",
  "requireOwner",
  "requirePacker",
  "authorize",
]);

const callsGuard = (node: ESTree.Node | null | undefined): boolean => {
  switch (node?.type) {
    case "CallExpression": {
      const name = lastName(node.callee);

      return (
        (name !== undefined && GUARD_NAMES.has(name)) ||
        callsGuard(node.callee) ||
        node.arguments.some(callsGuard)
      );
    }

    case "ArrowFunctionExpression":
    case "FunctionExpression":
      return callsGuard(node.body);
    case "BlockStatement":
      return node.body.some(callsGuard);
    case "ReturnStatement":
      return callsGuard(node.argument);
    case "ExpressionStatement":
      return callsGuard(node.expression);
    case "ConditionalExpression":
      return callsGuard(node.consequent) && callsGuard(node.alternate);
    default:
      return false;
  }
};

export const noRpcPermissionBypassRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require non-public RPC handlers in Api.toLayer to call an explicit permission or actor guard.",
    },
    messages: {
      missingGuard:
        'RPC handler "{{name}}" does not call an actor/role guard (e.g. `withActor`, `requireRole`, `requireOwner`). Add a guard or list genuine public routes in the allowlist.',
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const first = node.arguments[0];

        const handlers =
          memberName(node.callee) === "toLayer" && first?.type === "ObjectExpression"
            ? first.properties
            : [];

        const unguarded = handlers.flatMap((prop) => {
          const name = prop.type === "Property" ? keyName(prop.key) : undefined;

          return prop.type === "Property" &&
            name !== undefined &&
            !PUBLIC_ROUTES.has(name) &&
            !callsGuard(prop.value)
            ? [{ prop, name }]
            : [];
        });

        for (const { prop, name } of unguarded)
          context.report({ node: prop, messageId: "missingGuard", data: { name } });
      },
    };
  },
});
