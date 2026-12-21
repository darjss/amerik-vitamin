import { defineRule } from "vite-plus/lint/plugins";

export const noUnscopedEffectPromiseRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Disallow Effect.promise outside apps/api/src/http/crypto.ts." },
    messages: {
      unscopedEffectPromise:
        "Do not use `Effect.promise` outside `apps/api/src/http/crypto.ts`. Use `HttpClient`, `Effect.tryPromise`, or Effect-native APIs.",
    },
  },
  create(context) {
    const filename = context.filename.replaceAll("\\", "/");

    if (filename.endsWith("/apps/api/src/http/crypto.ts")) return {};

    return {
      CallExpression(node) {
        const { callee } = node;

        if (
          callee.type === "MemberExpression" &&
          callee.object.type === "Identifier" &&
          callee.object.name === "Effect" &&
          callee.property.type === "Identifier" &&
          callee.property.name === "promise"
        ) {
          context.report({ node, messageId: "unscopedEffectPromise" });
        }
      },
    };
  },
});
