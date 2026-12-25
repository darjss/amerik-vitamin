import { defineRule } from "vite-plus/lint/plugins";

import type { ESTree } from "vite-plus/lint/plugins";

import { dottedName, keyName, memberName } from "../shared/names.ts";

const ID_NAME = /^id$|Id$/u;

const isSchemaString = (value: ESTree.Node): boolean => {
  if (
    value.type === "CallExpression" &&
    value.callee.type === "MemberExpression" &&
    memberName(value.callee) === "check"
  ) {
    return isSchemaString(value.callee.object);
  }

  return dottedName(value) === "Schema.String";
};

export const noStringIdRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Disallow `id` and `*Id` typed as plain string or Schema.String." },
    messages: {
      stringId:
        '"{{name}}" is a plain string. Use its branded id from packages/contracts/src/ids.ts, or add one there.',
    },
  },
  create(context) {
    const report = (node: ESTree.Node, name: string | undefined) => {
      if (name !== undefined && ID_NAME.test(name)) {
        context.report({ node, messageId: "stringId", data: { name } });
      }
    };

    return {
      TSPropertySignature(node) {
        if (node.typeAnnotation?.typeAnnotation.type === "TSStringKeyword") {
          report(node, keyName(node.key));
        }
      },
      Identifier(node) {
        if (node.typeAnnotation?.typeAnnotation.type === "TSStringKeyword") {
          report(node, node.name);
        }
      },
      Property(node) {
        if (isSchemaString(node.value)) report(node, keyName(node.key));
      },
    };
  },
});
