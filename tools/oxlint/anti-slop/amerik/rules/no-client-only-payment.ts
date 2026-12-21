import { defineRule } from "vite-plus/lint/plugins";

import type { ESTree } from "vite-plus/lint/plugins";

const PAYMENT_FILE = /(?:\/pay(?:\/|\.|-|$)|\/payment)/iu;

const CLIENT_GUARD_NAMES = new Set([
  "isBrowser",
  "isClient",
  "isServer",
  "mounted",
  "isMounted",
  "hydrated",
  "isHydrated",
  "clientOnly",
]);

const referencesClientGuard = (node: ESTree.Node | null | undefined): boolean => {
  if (!node) return false;

  if (node.type === "Identifier") return CLIENT_GUARD_NAMES.has(node.name);

  if (node.type === "UnaryExpression") return referencesClientGuard(node.argument);

  if (node.type === "CallExpression") return referencesClientGuard(node.callee);

  if (node.type === "LogicalExpression") {
    return referencesClientGuard(node.left) || referencesClientGuard(node.right);
  }

  return false;
};

/** Payment pages must render amount and bank account in the initial SSR HTML response. */
export const noClientOnlyPaymentRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow client-only rendering guards (<Show when={isBrowser}>, onMount, client:only) in payment views.",
    },
    messages: {
      clientOnlyPayment:
        "Payment amount and bank account must render in the first HTML response. Do not gate them behind client-only checks or `onMount`.",
    },
  },
  create(context) {
    const file = context.filename.replaceAll("\\", "/");

    if (!PAYMENT_FILE.test(file) || file.includes(".test.")) return {};

    return {
      CallExpression(node) {
        if (node.callee.type === "Identifier" && node.callee.name === "onMount") {
          context.report({ node, messageId: "clientOnlyPayment" });
        }
      },
      JSXAttribute(node) {
        if (node.name.type === "JSXNamespacedName") {
          if (node.name.namespace.name === "client" && node.name.name.name === "only") {
            context.report({ node, messageId: "clientOnlyPayment" });
          }

          return;
        }

        if (node.name.name !== "when") return;
        const parent = node.parent;

        if (
          parent.type !== "JSXOpeningElement" ||
          parent.name.type !== "JSXIdentifier" ||
          parent.name.name !== "Show"
        ) {
          return;
        }

        if (
          node.value &&
          node.value.type === "JSXExpressionContainer" &&
          referencesClientGuard(node.value.expression)
        ) {
          context.report({ node, messageId: "clientOnlyPayment" });
        }
      },
    };
  },
});
