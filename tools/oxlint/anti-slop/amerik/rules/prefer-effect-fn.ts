import { defineRule } from "vite-plus/lint/plugins";

import type { ESTree } from "vite-plus/lint/plugins";

import { dottedName, memberName } from "../shared/names.ts";

const SERVICE_PATH = /(?:apps\/api\/src\/|packages\/[^/]+\/src\/)/iu;

const isEffectGenCall = (node: ESTree.Node | null | undefined): boolean => {
  if (node?.type !== "CallExpression" || node.callee.type !== "MemberExpression") return false;

  return (
    dottedName(node.callee) === "Effect.gen" ||
    (memberName(node.callee) === "pipe" && isEffectGenCall(node.callee.object))
  );
};

const returnsEffectGen = (fn: ESTree.Function | ESTree.ArrowFunctionExpression): boolean => {
  if (!fn.body) return false;

  if (fn.body.type !== "BlockStatement") return isEffectGenCall(fn.body);

  return fn.body.body.some(
    (stmt) => stmt.type === "ReturnStatement" && isEffectGenCall(stmt.argument),
  );
};

export const preferEffectFnRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        'Require exported service/operation functions returning Effect.gen(...) to be wrapped in Effect.fn("...").',
    },
    messages: {
      preferEffectFn:
        'Wrap exported operation "{{name}}" in `Effect.fn("{{name}}")(function* (...) { ... })` so traces identify the failing step.',
    },
  },
  create(context) {
    const file = context.filename.replaceAll("\\", "/");

    if (!SERVICE_PATH.test(file) || file.includes(".test.") || file.endsWith("/index.ts")) {
      return {};
    }

    return {
      ExportNamedDeclaration(node) {
        const { declaration } = node;

        if (!declaration) return;

        if (declaration.type === "FunctionDeclaration" && declaration.id) {
          if (returnsEffectGen(declaration)) {
            context.report({
              node: declaration,
              messageId: "preferEffectFn",
              data: { name: declaration.id.name },
            });
          }

          return;
        }

        if (declaration.type !== "VariableDeclaration") return;

        for (const declarator of declaration.declarations) {
          if (declarator.id.type !== "Identifier" || !declarator.init) continue;

          if (
            (declarator.init.type === "ArrowFunctionExpression" ||
              declarator.init.type === "FunctionExpression") &&
            returnsEffectGen(declarator.init)
          ) {
            context.report({
              node: declarator,
              messageId: "preferEffectFn",
              data: { name: declarator.id.name },
            });
          }
        }
      },
    };
  },
});
