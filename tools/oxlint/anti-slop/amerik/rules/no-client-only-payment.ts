import { defineRule } from "vite-plus/lint/plugins";

import type { ESTree } from "vite-plus/lint/plugins";

import { lastName } from "../shared/names.ts";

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
  switch (node?.type) {
    case "CallExpression":
      return (
        PAYMENT_FETCH_CALL.test(lastName(node.callee) ?? "") ||
        [node.callee, ...node.arguments].some(callsPaymentFetch)
      );
    case "ArrowFunctionExpression":
    case "FunctionExpression":
      return callsPaymentFetch(node.body);
    case "BlockStatement":
      return node.body.some(callsPaymentFetch);
    case "ExpressionStatement":
      return callsPaymentFetch(node.expression);
    case "VariableDeclaration":
      return node.declarations.some((declaration) => callsPaymentFetch(declaration.init));
    case "ConditionalExpression":
      return [node.test, node.consequent, node.alternate].some(callsPaymentFetch);
    case "LogicalExpression":
      return [node.left, node.right].some(callsPaymentFetch);
    case "UnaryExpression":
    case "ReturnStatement":
      return callsPaymentFetch(node.argument);
    case "SequenceExpression":
      return node.expressions.some(callsPaymentFetch);
    default:
      return false;
  }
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
