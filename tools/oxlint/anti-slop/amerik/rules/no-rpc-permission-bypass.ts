import { defineRule } from "vite-plus/lint/plugins";

import type { ESTree } from "vite-plus/lint/plugins";

const PUBLIC_ROUTES = new Set(["health"]);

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
  if (key.type === "Identifier") return key.name;

  return key.type === "Literal" ? String(key.value) : undefined;
};

const callsGuard = (node: ESTree.Node | null | undefined): boolean => {
  if (!node) return false;

  if (node.type === "CallExpression") {
    if (node.callee.type === "Identifier" && GUARD_NAMES.has(node.callee.name)) {
      return true;
    }

    if (
      node.callee.type === "MemberExpression" &&
      node.callee.property.type === "Identifier" &&
      GUARD_NAMES.has(node.callee.property.name)
    ) {
      return true;
    }

    if (callsGuard(node.callee)) return true;

    return node.arguments.some((arg) => callsGuard(arg));
  }

  if (node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression") {
    return callsGuard(node.body);
  }

  if (node.type === "BlockStatement") {
    return node.body.some((statement) => callsGuard(statement));
  }

  if (node.type === "ReturnStatement") return callsGuard(node.argument);

  if (node.type === "ExpressionStatement") return callsGuard(node.expression);

  if (node.type === "ConditionalExpression") {
    return callsGuard(node.consequent) && callsGuard(node.alternate);
  }

  return false;
};

/** Every non-public RPC handler must explicitly invoke an actor, role, or permission guard. */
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
        if (
          node.callee.type !== "MemberExpression" ||
          node.callee.property.type !== "Identifier" ||
          node.callee.property.name !== "toLayer"
        ) {
          return;
        }

        const firstArg = node.arguments[0];

        if (!firstArg || firstArg.type !== "ObjectExpression") return;

        for (const prop of firstArg.properties) {
          if (prop.type !== "Property") continue;
          const name = keyName(prop.key);

          if (name === undefined || PUBLIC_ROUTES.has(name)) continue;

          if (!callsGuard(prop.value)) {
            context.report({
              node: prop,
              messageId: "missingGuard",
              data: { name },
            });
          }
        }
      },
    };
  },
});
