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

const PAYMENT_FETCH_CALL = /(?:qpay|createpayment|loadpayment|fetchpayment|createinvoice)/iu;

const callsPaymentFetch = (node: ESTree.Node | null | undefined): boolean => {
  if (!node) return false;

  if (node.type === "CallExpression") {
    if (node.callee.type === "Identifier" && PAYMENT_FETCH_CALL.test(node.callee.name)) {
      return true;
    }

    if (
      node.callee.type === "MemberExpression" &&
      node.callee.property.type === "Identifier" &&
      PAYMENT_FETCH_CALL.test(node.callee.property.name)
    ) {
      return true;
    }

    return callsPaymentFetch(node.callee) || node.arguments.some((arg) => callsPaymentFetch(arg));
  }

  if (node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression") {
    return callsPaymentFetch(node.body);
  }

  if (node.type === "BlockStatement") {
    return node.body.some((statement) => callsPaymentFetch(statement));
  }

  if (node.type === "ExpressionStatement") {
    return callsPaymentFetch(node.expression);
  }

  if (node.type === "VariableDeclaration") {
    return node.declarations.some((declaration) => callsPaymentFetch(declaration.init));
  }

  if (node.type === "ConditionalExpression") {
    return (
      callsPaymentFetch(node.test) ||
      callsPaymentFetch(node.consequent) ||
      callsPaymentFetch(node.alternate)
    );
  }

  if (node.type === "LogicalExpression") {
    return callsPaymentFetch(node.left) || callsPaymentFetch(node.right);
  }

  if (node.type === "UnaryExpression") {
    return callsPaymentFetch(node.argument);
  }

  if (node.type === "ReturnStatement") {
    return callsPaymentFetch(node.argument);
  }

  if (node.type === "SequenceExpression") {
    return node.expressions.some((expr) => callsPaymentFetch(expr));
  }

  return false;
};

export const noClientOnlyPaymentRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow client-only rendering guards (<Show when={isBrowser}>, onMount, client:only) and createEffect QPay/payment fetches in payment views.",
    },
    messages: {
      clientOnlyPayment:
        "Payment amount and bank account must render in the first HTML response. Do not gate them behind client-only checks or `onMount`.",
      effectPaymentFetch:
        "Load QPay invoices and payment details during SSR instead of fetching them inside `createEffect`.",
    },
  },
  create(context) {
    const file = context.filename.replaceAll("\\", "/");

    if (!PAYMENT_FILE.test(file) || file.includes(".test.")) return {};

    return {
      CallExpression(node) {
        if (node.callee.type === "Identifier" && node.callee.name === "onMount") {
          context.report({ node, messageId: "clientOnlyPayment" });

          return;
        }

        if (
          node.callee.type === "Identifier" &&
          node.callee.name === "createEffect" &&
          node.arguments.some((arg) => callsPaymentFetch(arg))
        ) {
          context.report({ node, messageId: "effectPaymentFetch" });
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
