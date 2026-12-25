import { defineRule } from "vite-plus/lint/plugins";

import type { ESTree } from "vite-plus/lint/plugins";

import { dottedName, memberName } from "../shared/names.ts";

const BROAD_EFFECT_CATCH = new Set(["Effect.catchAll", "Effect.catch"]);

const isSwallowBody = (body: ESTree.Node): boolean => {
  if (body.type === "Literal") {
    return body.value === 0 || body.value === null || body.value === false || body.value === "";
  }

  if (body.type === "Identifier") return body.name === "undefined";

  if (body.type === "ArrayExpression") return body.elements.length === 0;

  if (body.type === "ObjectExpression") return body.properties.length === 0;

  if (body.type === "BlockStatement") return body.body.length === 0;

  return false;
};

const isPromiseSwallow = (handler: ESTree.Node | undefined): boolean => {
  if (!handler) return false;

  if (handler.type !== "ArrowFunctionExpression" && handler.type !== "FunctionExpression") {
    return false;
  }

  return handler.body !== null && isSwallowBody(handler.body);
};

export const preferCatchTagsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Prefer Effect.catchTag/catchTags over broad Effect.catchAll/Effect.catch or swallowing Promise .catch handlers.",
    },
    messages: {
      preferCatchTags:
        "Handle named error tags with `Effect.catchTag` or `Effect.catchTags` instead of `Effect.{{name}}`.",
      swallowedPromiseCatch:
        "Do not swallow Promise rejections with a default fallback. Handle or log the error explicitly.",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const name = memberName(node.callee);
        const target = dottedName(node.callee);

        if (name !== undefined && target !== undefined && BROAD_EFFECT_CATCH.has(target)) {
          context.report({ node, messageId: "preferCatchTags", data: { name } });
        } else if (name === "catch" && isPromiseSwallow(node.arguments[0])) {
          context.report({ node, messageId: "swallowedPromiseCatch" });
        }
      },
    };
  },
});
