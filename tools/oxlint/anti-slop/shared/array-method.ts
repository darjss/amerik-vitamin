import type { ESTree, SourceCode, Variable } from "@oxlint/plugins";

import { unwrapExpression } from "./ast.ts";
import { isReassigned, resolveVariable } from "./scope.ts";

/** Resolve a local binding by scope, not by identifier spelling. */
export function resolveArrayBinding(sourceCode: SourceCode, node: ESTree.Node): Variable | null {
  const identifier = unwrapExpression(node);
  return identifier.type === "Identifier" ? resolveVariable(sourceCode, identifier) : null;
}

/** Return the value a plain `const` binding was declared with. */
export function constInitializer(variable: Variable): ESTree.Expression | null {
  for (const { node, type } of variable.defs) {
    if (
      type === "Variable" && node.type === "VariableDeclarator" &&
      node.id.type === "Identifier" && node.init !== null &&
      node.parent.type === "VariableDeclaration" && node.parent.kind === "const"
    ) {
      return node.init;
    }
  }
  return null;
}

/** Read static method names, including computed string literals, without evaluating expressions. */
export function arrayMethodTarget(
  node: ESTree.Node,
): { readonly name: string; readonly object: ESTree.Node } | null {
  const callee = unwrapExpression(node);
  if (callee.type !== "MemberExpression") return null;
  const { computed, object, property } = callee;
  if (!computed && property.type === "Identifier") return { name: property.name, object };
  if (computed && property.type === "Literal" && typeof property.value === "string") {
    return { name: property.value, object };
  }
  return null;
}

function isArrayAnnotation(type: ESTree.TSType): boolean {
  if (type.type === "TSArrayType" || type.type === "TSTupleType") return true;
  if (type.type === "TSParenthesizedType") return isArrayAnnotation(type.typeAnnotation);
  if (type.type === "TSTypeOperator" && type.operator === "readonly") {
    return isArrayAnnotation(type.typeAnnotation);
  }
  return (
    type.type === "TSTypeReference" && type.typeName.type === "Identifier" &&
    (type.typeName.name === "Array" || type.typeName.name === "ReadonlyArray")
  );
}

/** Recognize local array evidence; unknown receivers and iterator pipelines are deliberately excluded. */
export function isKnownArrayExpression(
  sourceCode: SourceCode,
  node: ESTree.Node,
  visited = new Set<Variable>(),
): boolean {
  const expression = unwrapExpression(node);
  if (expression.type === "ArrayExpression") return true;
  if (expression.type === "CallExpression") {
    const method = arrayMethodTarget(expression.callee);
    return (
      method !== null &&
      ["map", "filter", "flatMap", "slice", "concat", "toSorted", "toReversed", "toSpliced"].includes(method.name) &&
      isKnownArrayExpression(sourceCode, method.object, visited)
    );
  }
  const variable = resolveArrayBinding(sourceCode, expression);
  if (variable === null || visited.has(variable)) return false;
  visited.add(variable);
  if (isReassigned(variable)) return false;
  for (const identifier of variable.identifiers) {
    const annotation = identifier.typeAnnotation?.typeAnnotation;
    if (annotation !== undefined) return isArrayAnnotation(annotation);
  }
  const initializer = constInitializer(variable);
  return initializer !== null && isKnownArrayExpression(sourceCode, initializer, visited);
}
