import type { ESTree, SourceCode } from "@oxlint/plugins";

import { childNodes, typeReferenceName, type VisitorKeys } from "./ast.ts";

type TypeBinding = {
  readonly alias: ESTree.TSTypeAliasDeclaration | null;
  readonly name: string;
  readonly scope: ESTree.Node;
};

type Substitution = {
  readonly substitutions: Substitutions;
  readonly type: ESTree.TSType;
};

type Substitutions = ReadonlyMap<string, Substitution>;

export type TypeEnvironment = {
  readonly bindingsByName: ReadonlyMap<string, readonly TypeBinding[]>;
  readonly interfaces: ReadonlyMap<string, readonly ESTree.TSInterfaceDeclaration[]>;
  readonly visitorKeys: VisitorKeys;
};

export type ResolvedTypeMatcher = (
  type: ESTree.TSType,
  matches: (child: ESTree.TSType) => boolean,
) => boolean;

const environmentsByProgram = new WeakMap<ESTree.Program, TypeEnvironment>();

function enclosingTypeScope(node: ESTree.Node): ESTree.Node {
  let current: ESTree.Node | null = node.parent;
  while (current !== null) {
    if (
      current.type === "Program" ||
      current.type === "BlockStatement" ||
      current.type === "TSModuleBlock" ||
      current.type === "StaticBlock" ||
      current.type === "SwitchStatement"
    ) {
      return current;
    }
    current = current.parent;
  }
  return node;
}

function declaredTypeBinding(node: ESTree.Node): Omit<TypeBinding, "scope"> | null {
  if (node.type === "TSTypeAliasDeclaration") {
    return { alias: node, name: node.id.name };
  }
  if (
    node.type === "TSInterfaceDeclaration" ||
    node.type === "TSEnumDeclaration" ||
    node.type === "ClassDeclaration" ||
    node.type === "ClassExpression"
  ) {
    return node.id === null ? null : { alias: null, name: node.id.name };
  }
  if (
    node.type === "ImportSpecifier" ||
    node.type === "ImportDefaultSpecifier" ||
    node.type === "ImportNamespaceSpecifier"
  ) {
    return { alias: null, name: node.local.name };
  }
  return null;
}

function collectTypeBindings(
  node: ESTree.Node,
  visitorKeys: VisitorKeys,
  bindingsByName: Map<string, TypeBinding[]>,
): void {
  const declared = declaredTypeBinding(node);
  if (declared !== null) {
    const bindings = bindingsByName.get(declared.name) ?? [];
    bindings.push({ ...declared, scope: enclosingTypeScope(node) });
    bindingsByName.set(declared.name, bindings);
  }
  for (const child of childNodes(node, visitorKeys)) {
    collectTypeBindings(child, visitorKeys, bindingsByName);
  }
}

function moduleInterfaces(program: ESTree.Program): TypeEnvironment["interfaces"] {
  const interfaces = new Map<string, ESTree.TSInterfaceDeclaration[]>();
  for (const statement of program.body) {
    const declaration =
      statement.type === "ExportNamedDeclaration" || statement.type === "ExportDefaultDeclaration"
        ? statement.declaration
        : statement;
    if (declaration?.type !== "TSInterfaceDeclaration") continue;
    const declarations = interfaces.get(declaration.id.name) ?? [];
    declarations.push(declaration);
    interfaces.set(declaration.id.name, declarations);
  }
  return interfaces;
}

/** Collect every type declaration in the file being linted, once per file. */
export function typeEnvironment({ ast, visitorKeys }: SourceCode): TypeEnvironment {
  const cached = environmentsByProgram.get(ast);
  if (cached !== undefined) return cached;
  const bindingsByName = new Map<string, TypeBinding[]>();
  collectTypeBindings(ast, visitorKeys, bindingsByName);
  const environment = { bindingsByName, interfaces: moduleInterfaces(ast), visitorKeys };
  environmentsByProgram.set(ast, environment);
  return environment;
}

function infersType(node: ESTree.Node, name: string, visitorKeys: VisitorKeys): boolean {
  return (
    (node.type === "TSInferType" && node.typeParameter.name.name === name) ||
    childNodes(node, visitorKeys).some((child) => infersType(child, name, visitorKeys))
  );
}

/** Return whether a type parameter in scope at a node has this name and can shadow a module alias. */
function isTypeParameter(name: string, use: ESTree.Node, visitorKeys: VisitorKeys): boolean {
  let descendant = use;
  let current: ESTree.Node | null = use;
  while (current !== null && current.type !== "Program") {
    if (
      "typeParameters" in current &&
      current.typeParameters?.params.some((parameter) => parameter.name.name === name)
    ) {
      return true;
    }
    if (
      current.type === "TSMappedType" &&
      (descendant === current.nameType || descendant === current.typeAnnotation) &&
      current.key.name === name
    ) {
      return true;
    }
    if (
      current.type === "TSConditionalType" &&
      descendant === current.trueType &&
      infersType(current.extendsType, name, visitorKeys)
    ) {
      return true;
    }
    descendant = current;
    current = current.parent;
  }
  return false;
}

function nearestTypeBindings(
  name: string,
  use: ESTree.Node,
  environment: TypeEnvironment,
): readonly TypeBinding[] {
  const candidates = environment.bindingsByName.get(name) ?? [];
  let scope: ESTree.Node | null = candidates.length === 0 ? null : use;
  while (scope !== null) {
    const nearest = candidates.filter((candidate) => candidate.scope === scope);
    if (nearest.length > 0) return nearest;
    scope = scope.parent;
  }
  return [];
}

/** Resolve the nearest visible alias with this name, respecting lexical shadowing. */
export function visibleTypeAlias(
  name: string,
  use: ESTree.Node,
  environment: TypeEnvironment,
): ESTree.TSTypeAliasDeclaration | null {
  const bindings = nearestTypeBindings(name, use, environment);
  return bindings.length === 1 && !isTypeParameter(name, use, environment.visitorKeys)
    ? (bindings[0]?.alias ?? null)
    : null;
}

/** Return whether a local declaration shadows a built-in type at this use. */
export function hasVisibleTypeBinding(
  name: string,
  use: ESTree.Node,
  environment: TypeEnvironment,
): boolean {
  return (
    isTypeParameter(name, use, environment.visitorKeys) ||
    nearestTypeBindings(name, use, environment).length > 0
  );
}

function aliasSubstitutions(
  alias: ESTree.TSTypeAliasDeclaration,
  reference: ESTree.TSTypeReference,
  base: Substitutions,
): Substitutions | null {
  const parameters = alias.typeParameters?.params ?? [];
  const arguments_ = reference.typeArguments?.params ?? [];
  const next = new Map(base);
  for (const [index, parameter] of parameters.entries()) {
    const explicitArgument = arguments_[index];
    const argument = explicitArgument ?? parameter.default;
    if (argument === null || argument === undefined) return null;
    const argumentSubstitutions = explicitArgument === undefined ? next : base;
    next.set(parameter.name.name, {
      type: argument,
      substitutions: new Map(argumentSubstitutions),
    });
  }
  return next;
}

/** Match a type or any of its union members after resolving aliases and their type parameters. */
export function resolvedTypeMatches(
  type: ESTree.TSType,
  environment: TypeEnvironment,
  matcher: ResolvedTypeMatcher,
): boolean {
  const evaluate = (
    current: ESTree.TSType,
    substitutions: Substitutions,
    resolvingAliases: ReadonlySet<ESTree.TSTypeAliasDeclaration>,
  ): boolean => {
    const matches = (child: ESTree.TSType) => evaluate(child, substitutions, resolvingAliases);
    if (current.type === "TSParenthesizedType") return matches(current.typeAnnotation);
    if (current.type === "TSUnionType") return current.types.some(matches);
    const name = current.type === "TSTypeReference" ? typeReferenceName(current) : null;
    if (current.type === "TSTypeReference" && name !== null) {
      const substitution = substitutions.get(name);
      if (substitution !== undefined && !current.typeArguments?.params.length) {
        return evaluate(substitution.type, substitution.substitutions, resolvingAliases);
      }
      const alias = visibleTypeAlias(name, current, environment);
      if (alias !== null && !resolvingAliases.has(alias)) {
        const nextSubstitutions = aliasSubstitutions(alias, current, substitutions);
        if (nextSubstitutions !== null) {
          return evaluate(
            alias.typeAnnotation,
            nextSubstitutions,
            new Set([...resolvingAliases, alias]),
          );
        }
      }
    }
    return matcher(current, matches);
  };

  return evaluate(type, new Map(), new Set());
}
