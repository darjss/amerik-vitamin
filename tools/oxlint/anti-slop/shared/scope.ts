import type { ESTree, Scope, SourceCode, Variable } from "@oxlint/plugins";

type Identifier = Extract<ESTree.Node, { type: "Identifier" }>;

/** Resolve an identifier to its binding by walking lexical scopes upward. */
export function resolveVariable(sourceCode: SourceCode, identifier: Identifier): Variable | null {
  let scope: Scope | null = sourceCode.getScope(identifier);
  while (scope !== null) {
    const variable = scope.set.get(identifier.name);
    if (variable !== undefined) return variable;
    scope = scope.upper;
  }
  return null;
}

/** Report whether an expression names a global that no local binding shadows. */
export function isGlobalIdentifier(
  sourceCode: SourceCode,
  expression: ESTree.Node,
  name: string,
): boolean {
  if (expression.type !== "Identifier" || expression.name !== name) return false;
  if (sourceCode.isGlobalReference(expression)) return true;
  const variable = resolveVariable(sourceCode, expression);
  return variable === null || variable.defs.length === 0;
}

export function isReassigned(variable: Variable): boolean {
  return variable.references.some((reference) => reference.isWrite() && !reference.init);
}
