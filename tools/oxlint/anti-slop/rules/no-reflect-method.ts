import { defineRule } from "@oxlint/plugins";

import { isGlobalIdentifier } from "../shared/scope.ts";

const reflectMethodRule = (method: string, description: string, message: string) =>
  defineRule({
    meta: { type: "problem", docs: { description }, messages: { reflectMethod: message } },
    createOnce(context) {
      return {
        CallExpression(node) {
          const { callee } = node;
          if (callee.type !== "MemberExpression") return;
          if (!isGlobalIdentifier(context.sourceCode, callee.object, "Reflect")) return;
          const { property } = callee;
          const callsMethod = callee.computed
            ? property.type === "Literal" && property.value === method
            : property.type === "Identifier" && property.name === method;
          if (callsMethod) context.report({ node, messageId: "reflectMethod" });
        },
      };
    },
  });

/** Ban Reflect.apply, which bypasses ordinary typed function calls. */
export const noReflectApplyRule = reflectMethodRule(
  "apply",
  "Disallow Reflect.apply; call typed functions directly or model dynamic dispatch behind an interface.",
  "Replace `Reflect.apply` with a typed function call. Model dynamic dispatch behind a named interface.",
);

/** Ban Reflect.get, which bypasses ordinary property access and useful type evidence. */
export const noReflectGetRule = reflectMethodRule(
  "get",
  "Disallow Reflect.get; use typed property access or parse dynamic input into a domain type.",
  "Replace `Reflect.get` with typed property access. Parse dynamic input into a named domain type before reading it.",
);
