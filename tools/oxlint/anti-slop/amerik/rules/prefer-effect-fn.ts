import { defineRule } from "vite-plus/lint/plugins";

import type { ESTree } from "vite-plus/lint/plugins";

const SERVICE_PATH = /(?:apps\/api\/src\/|packages\/[^/]+\/src\/)/iu;

const isEffectGenCall = (node: ESTree.Node | null | undefined): boolean => {
  if (!node) return false;

  if (node.type === "CallExpression") {
    if (
      node.callee.type === "MemberExpression" &&
      node.callee.object.type === "Identifier" &&
      node.callee.object.name === "Effect" &&
      node.callee.property.type === "Identifier" &&
      node.callee.property.name === "gen"
    ) {
      return true;
    }

    // `Effect.gen(...).pipe(...)`
    if (
      node.callee.type === "MemberExpression" &&
      node.callee.property.type === "Identifier" &&
      node.callee.property.name === "pipe"
    ) {
      return isEffectGenCall(node.callee.object);
    }
  }

  return false;
};

const returnsEffectGen = (fn: ESTree.Function | ESTree.ArrowFunctionExpression): boolean => {
  if (!fn.body) return false;

  if (fn.body.type !== "BlockStatement") return isEffectGenCall(fn.body);

  return fn.body.body.some(
    (stmt) => stmt.type === "ReturnStatement" && isEffectGenCall(stmt.argument),
  );
};

/** Exported Effect operations are wrapped in `Effect.fn("...")` so spans name the failing step. */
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
