import { defineRule } from "@oxlint/plugins";

import { typeReferenceName } from "../shared/ast.ts";
import {
  classifyUnsafeDictionary,
  classifyUnsafeDictionaryValue,
} from "../shared/dictionary-types.ts";
import {
  typeEnvironment,
  visibleTypeAlias,
  type TypeEnvironment,
} from "../shared/type-alias-resolution.ts";

import type { ESTree } from "@oxlint/plugins";

/** Return whether a type can contain a dictionary; every other type classifies as safe. */
function canBeDictionary(node: ESTree.Node): node is ESTree.TSType {
  return (
    node.type === "TSTypeReference" ||
    node.type === "TSTypeLiteral" ||
    node.type === "TSMappedType" ||
    node.type === "TSParenthesizedType" ||
    node.type === "TSTypeOperator"
  );
}

function isInsideTypeAliasDeclaration(node: ESTree.Node): boolean {
  let current: ESTree.Node | null = node.parent;
  while (current !== null && current.type !== "Program") {
    if (current.type === "TSTypeAliasDeclaration") return true;
    current = current.parent;
  }
  return false;
}

function isPlainAliasConsumerUse(node: ESTree.TSType, environment: TypeEnvironment): boolean {
  if (node.type !== "TSTypeReference" || node.typeArguments?.params.length) return false;
  const name = typeReferenceName(node);
  return (
    name !== null &&
    visibleTypeAlias(name, node, environment) !== null &&
    !isInsideTypeAliasDeclaration(node)
  );
}

function isInsideTypeParameterConstraint(node: ESTree.TSType): boolean {
  let child: ESTree.Node = node;
  let parent: ESTree.Node | null = child.parent;
  while (parent !== null && parent.type !== "Program") {
    if (parent.type === "TSTypeParameter" && parent.constraint === child) return true;
    child = parent;
    parent = child.parent;
  }
  return false;
}

function isInsideUnsafeDictionary(node: ESTree.TSType, environment: TypeEnvironment): boolean {
  let current: ESTree.Node | null = node.parent;
  while (current !== null && current.type !== "Program") {
    if (canBeDictionary(current) && classifyUnsafeDictionary(current, environment) !== null) {
      return true;
    }
    current = current.parent;
  }
  return false;
}

/** Disallow object-dictionary contracts whose direct value type is an unsafe escape hatch. */
export const noUnsafeDictionaryTypeRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow object-dictionary contracts whose direct value type is unknown, any, object, {}, or a union/alias containing one of those escape hatches.",
    },
    messages: {
      unsafeDictionary:
        "This dictionary's {{value}} value type gives callers no concrete value contract. Use an owner/schema-derived value type; parse external payloads before insertion.",
    },
  },
  createOnce(context) {
    const reportIfUnsafe = (node: ESTree.TSType) => {
      const environment = typeEnvironment(context.sourceCode);
      if (isInsideTypeParameterConstraint(node)) return;
      if (isPlainAliasConsumerUse(node, environment)) return;
      const value = classifyUnsafeDictionary(node, environment);
      if (value === null || isInsideUnsafeDictionary(node, environment)) return;
      context.report({ node, messageId: "unsafeDictionary", data: { value } });
    };

    return {
      TSTypeReference: reportIfUnsafe,
      TSTypeLiteral: reportIfUnsafe,
      TSMappedType: reportIfUnsafe,
      TSIndexSignature(node) {
        if (node.typeAnnotation === null || node.parent.type === "TSTypeLiteral") return;
        const value = classifyUnsafeDictionaryValue(
          node.typeAnnotation.typeAnnotation,
          typeEnvironment(context.sourceCode),
        );
        if (value !== null) context.report({ node, messageId: "unsafeDictionary", data: { value } });
      },
    };
  },
});
