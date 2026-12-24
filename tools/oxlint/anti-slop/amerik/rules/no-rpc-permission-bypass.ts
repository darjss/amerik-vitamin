import { defineRule } from "vite-plus/lint/plugins";

import type { ESTree } from "vite-plus/lint/plugins";

const PUBLIC_ROUTES = new Set([
  "health",
  "storeConfig",
  "subscribeRestockWaitlist",
  "logStoreSearch",
  "listStoreCatalog",
  "getStoreProduct",
  "searchStoreProducts",
  "placeStoreOrder",
  "resolvePaymentLink",
  "resolveOrderTracking",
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

const keyName = (key: ESTree.Node) => {
  switch (key.type) {
    case "Identifier":
      return key.name;
    case "Literal":
      return String(key.value);
    default:
      return undefined;
  }
};

const callsGuard = (node: ESTree.Node | null | undefined): boolean => {
  switch (node?.type) {
    case "CallExpression": {
      const callee = node.callee;

      const guarded =
        (callee.type === "Identifier" && GUARD_NAMES.has(callee.name)) ||
        (callee.type === "MemberExpression" &&
          callee.property.type === "Identifier" &&
          GUARD_NAMES.has(callee.property.name));

      return guarded || callsGuard(callee) || node.arguments.some(callsGuard);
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
          node.callee.type === "MemberExpression" &&
          node.callee.property.type === "Identifier" &&
          node.callee.property.name === "toLayer" &&
          first?.type === "ObjectExpression"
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
