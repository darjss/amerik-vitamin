import { defineRule } from "vite-plus/lint/plugins";

import { dottedName } from "../shared/names.ts";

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
        if (dottedName(node.callee) === "Effect.promise") {
          context.report({ node, messageId: "unscopedEffectPromise" });
        }
      },
    };
  },
});
