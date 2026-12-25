import type { ESTree } from "@oxlint/plugins";

import { typeReferenceName, unwrapExpression } from "./ast.ts";
import {
  hasVisibleTypeBinding,
  visibleTypeAlias,
  type TypeEnvironment,
} from "./type-alias-resolution.ts";

const TRANSPARENT_WRAPPERS = new Set(["Readonly", "Partial", "Required", "NonNullable"]);

const KNOWN_EVIDENCE = new Set([
  "ArrayExpression",
  "ArrowFunctionExpression",
  "ClassExpression",
  "FunctionExpression",
  "Literal",
  "NewExpression",
  "ObjectExpression",
  "TemplateLiteral",
  "UnaryExpression",
]);

type Substitutions = ReadonlyMap<string, ESTree.TSType>;

/** A type reached from an annotation, with the type arguments and aliases already followed. */
type ResolvedType = {
  readonly type: ESTree.TSType;
  readonly substitutions: Substitutions;
  readonly resolvingAliases: ReadonlySet<string>;
};

export type UnsafeDictionaryValue = "any" | "empty-object" | "object" | "union" | "unknown";

export type WideningTarget =
  | "anonymous object"
  | "generic container"
  | "object"
  | "open dictionary"
  | "unknown";

const unresolved = (type: ESTree.TSType): ResolvedType => ({
  type,
  substitutions: new Map(),
  resolvingAliases: new Set(),
});

function isBuiltIn(name: string, use: ESTree.Node, environment: TypeEnvironment): boolean {
  return !hasVisibleTypeBinding(name, use, environment);
}

function isTransparentWrapper(name: string, use: ESTree.Node, environment: TypeEnvironment) {
  return TRANSPARENT_WRAPPERS.has(name) && isBuiltIn(name, use, environment);
}

function unwrapTransparentType(type: ESTree.TSType): ESTree.TSType {
  let current = type;
  while (
    current.type === "TSParenthesizedType" ||
    (current.type === "TSTypeOperator" && current.operator === "readonly")
  ) {
    current = current.typeAnnotation;
  }
  return current;
}

function isUnappliedReferenceTo(type: ESTree.TSType, name: string): boolean {
  const unwrapped = unwrapTransparentType(type);
  return (
    unwrapped.type === "TSTypeReference" &&
    typeReferenceName(unwrapped) === name &&
    !unwrapped.typeArguments?.params.length
  );
}

function hasOnlyNeverMembers(members: readonly ESTree.TSSignature[]): boolean {
  return members.every(
    (member) =>
      member.type === "TSPropertySignature" &&
      member.optional === true &&
      member.typeAnnotation !== null &&
      member.typeAnnotation !== undefined &&
      unwrapTransparentType(member.typeAnnotation.typeAnnotation).type === "TSNeverKeyword",
  );
}

function hasIndexSignature(type: ESTree.TSTypeLiteral): boolean {
  return type.members.some((member) => member.type === "TSIndexSignature");
}

function resolvedSubstitutionArgument(
  type: ESTree.TSType,
  base: Substitutions,
  resolving: ReadonlySet<string> = new Set(),
): ESTree.TSType {
  const unwrapped = unwrapTransparentType(type);
  if (unwrapped.type !== "TSTypeReference") return type;
  const name = typeReferenceName(unwrapped);
  if (name === null || resolving.has(name)) return type;
  const substitution = base.get(name);
  if (substitution === undefined) return type;
  return resolvedSubstitutionArgument(substitution, base, new Set([...resolving, name]));
}

function aliasSubstitution(
  alias: ESTree.TSTypeAliasDeclaration,
  type: ESTree.TSTypeReference,
  base: Substitutions,
): Substitutions | null {
  const parameters = alias.typeParameters?.params ?? [];
  const arguments_ = type.typeArguments?.params ?? [];
  const next = new Map(base);
  for (const [index, parameter] of parameters.entries()) {
    const argument = arguments_[index] ?? parameter.default;
    if (argument === null || argument === undefined) return null;
    next.set(parameter.name.name, resolvedSubstitutionArgument(argument, next));
  }
  return next;
}

/** Follow a reference one step: to its type argument, through a transparent wrapper, or into its alias. */
function followReference(
  reference: ESTree.TSTypeReference,
  name: string,
  from: ResolvedType,
  environment: TypeEnvironment,
): ResolvedType | null {
  const substitution = from.substitutions.get(name);
  if (substitution !== undefined) {
    return isUnappliedReferenceTo(substitution, name) ? null : { ...from, type: substitution };
  }
  if (isTransparentWrapper(name, reference, environment)) {
    const wrapped = reference.typeArguments?.params[0];
    return wrapped === undefined ? null : { ...from, type: wrapped };
  }
  const alias = visibleTypeAlias(name, reference, environment);
  if (alias === null || from.resolvingAliases.has(name)) return null;
  const substitutions = aliasSubstitution(alias, reference, from.substitutions);
  if (substitutions === null) return null;
  return {
    type: alias.typeAnnotation,
    substitutions,
    resolvingAliases: new Set([...from.resolvingAliases, name]),
  };
}

function unsafeDirectValue(
  value: ResolvedType,
  environment: TypeEnvironment,
): UnsafeDictionaryValue | null {
  const memberValue = (type: ESTree.TSType) => unsafeDirectValue({ ...value, type }, environment);
  const unwrapped = unwrapTransparentType(value.type);
  if (unwrapped.type === "TSUnknownKeyword") return "unknown";
  if (unwrapped.type === "TSAnyKeyword") return "any";
  if (unwrapped.type === "TSObjectKeyword") return "object";
  if (unwrapped.type === "TSTypeLiteral" && hasOnlyNeverMembers(unwrapped.members)) {
    return "empty-object";
  }
  if (unwrapped.type === "TSUnionType") {
    return unwrapped.types.some((member) => memberValue(member) !== null) ? "union" : null;
  }
  if (unwrapped.type === "TSIntersectionType") {
    const unsafeMembers = unwrapped.types.map(memberValue);
    if (unsafeMembers.includes("any")) return "any";
    return unsafeMembers.includes(null) ? null : (unsafeMembers[0] ?? null);
  }
  if (unwrapped.type !== "TSTypeReference") return null;
  const name = typeReferenceName(unwrapped);
  if (name === null) return null;
  if (isTransparentWrapper(name, unwrapped, environment)) {
    const wrapped = unwrapped.typeArguments?.params[0];
    return wrapped === undefined ? null : memberValue(wrapped);
  }
  const interfaces = environment.interfaces.get(name);
  if (interfaces !== undefined && !value.substitutions.has(name)) {
    const [declaration] = interfaces;
    return interfaces.length === 1 &&
      declaration?.extends.length === 0 &&
      hasOnlyNeverMembers(declaration.body.body)
      ? "empty-object"
      : null;
  }
  const next = followReference(unwrapped, name, value, environment);
  return next === null ? null : unsafeDirectValue(next, environment);
}

function dictionaryValueTypes(
  dictionary: ResolvedType,
  environment: TypeEnvironment,
): readonly ResolvedType[] {
  const unwrapped = unwrapTransparentType(dictionary.type);

  if (unwrapped.type === "TSTypeLiteral") {
    return unwrapped.members.flatMap((member) =>
      member.type === "TSIndexSignature" && member.typeAnnotation !== null
        ? [{ ...dictionary, type: member.typeAnnotation.typeAnnotation }]
        : [],
    );
  }

  if (unwrapped.type === "TSMappedType") {
    return unwrapped.typeAnnotation === null
      ? []
      : [{ ...dictionary, type: unwrapped.typeAnnotation }];
  }

  if (unwrapped.type !== "TSTypeReference") return [];
  const name = typeReferenceName(unwrapped);
  if (name === null) return [];

  if (!dictionary.substitutions.has(name) && isBuiltIn(name, unwrapped, environment)) {
    const [first, second] = unwrapped.typeArguments?.params ?? [];
    if (name === "Record") return second === undefined ? [] : [{ ...dictionary, type: second }];
    if (name === "Pick" || name === "Omit") {
      return first === undefined
        ? []
        : dictionaryValueTypes({ ...dictionary, type: first }, environment);
    }
  }

  const next = followReference(unwrapped, name, dictionary, environment);
  return next === null ? [] : dictionaryValueTypes(next, environment);
}

export function classifyUnsafeDictionaryValue(
  valueType: ESTree.TSType,
  environment: TypeEnvironment,
): UnsafeDictionaryValue | null {
  return unsafeDirectValue(unresolved(valueType), environment);
}

export function classifyUnsafeDictionary(
  type: ESTree.TSType,
  environment: TypeEnvironment,
): UnsafeDictionaryValue | null {
  for (const value of dictionaryValueTypes(unresolved(type), environment)) {
    const unsafeValue = unsafeDirectValue(
      { ...value, resolvingAliases: new Set() },
      environment,
    );
    if (unsafeValue !== null) return unsafeValue;
  }
  return null;
}

export function classifyWideningTarget(
  type: ESTree.TSType,
  environment: TypeEnvironment,
): WideningTarget | null {
  const unwrapped = unwrapTransparentType(type);
  if (unwrapped.type === "TSTypeLiteral" && !hasIndexSignature(unwrapped)) {
    return unwrapped.members.length > 0 ? "anonymous object" : null;
  }
  if (unwrapped.type === "TSMappedType") return "open dictionary";
  const target = classifyBroadTarget(unresolved(unwrapped), environment);
  const name = unwrapped.type === "TSTypeReference" ? typeReferenceName(unwrapped) : null;
  if (unwrapped.type !== "TSTypeReference" || name === null) return target;
  if (isTransparentWrapper(name, unwrapped, environment)) {
    const wrapped = unwrapped.typeArguments?.params[0];
    return wrapped === undefined ? null : classifyWideningTarget(wrapped, environment);
  }
  const alias = visibleTypeAlias(name, unwrapped, environment);
  if (!alias?.typeParameters?.params.length) return target;
  return target === "open dictionary" ? "generic container" : null;
}

function isBroadKey(
  key: ESTree.TSType,
  environment: TypeEnvironment,
  substitutions: Substitutions,
  visitedAliases: ReadonlySet<string> = new Set(),
): boolean {
  const unwrapped = unwrapTransparentType(key);
  if (
    unwrapped.type === "TSStringKeyword" ||
    unwrapped.type === "TSNumberKeyword" ||
    unwrapped.type === "TSSymbolKeyword"
  ) {
    return true;
  }
  if (unwrapped.type === "TSUnionType") {
    return unwrapped.types.some((member) =>
      isBroadKey(member, environment, substitutions, visitedAliases),
    );
  }
  if (unwrapped.type !== "TSTypeReference") return false;
  const name = typeReferenceName(unwrapped);
  if (name === null) return false;
  const substitution = substitutions.get(name);
  if (substitution !== undefined && !isUnappliedReferenceTo(substitution, name)) {
    return isBroadKey(substitution, environment, substitutions, visitedAliases);
  }
  if (name === "PropertyKey" && isBuiltIn(name, unwrapped, environment)) return true;
  const alias = visibleTypeAlias(name, unwrapped, environment);
  if (alias === null || alias.typeParameters?.params.length || visitedAliases.has(name)) {
    return false;
  }
  return isBroadKey(
    alias.typeAnnotation,
    environment,
    substitutions,
    new Set([...visitedAliases, name]),
  );
}

function classifyBroadTarget(
  target: ResolvedType,
  environment: TypeEnvironment,
): "object" | "open dictionary" | "unknown" | null {
  const { substitutions } = target;
  const unwrapped = unwrapTransparentType(target.type);
  if (unwrapped.type === "TSUnknownKeyword") return "unknown";
  if (unwrapped.type === "TSObjectKeyword") return "object";
  if (unwrapped.type === "TSTypeLiteral") {
    return hasIndexSignature(unwrapped) ? "open dictionary" : null;
  }
  if (unwrapped.type === "TSMappedType") {
    return isBroadKey(unwrapped.constraint, environment, substitutions) ? "open dictionary" : null;
  }
  if (unwrapped.type !== "TSTypeReference") return null;
  const name = typeReferenceName(unwrapped);
  if (name === null) return null;
  if (
    name === "Record" &&
    !substitutions.has(name) &&
    isBuiltIn(name, unwrapped, environment)
  ) {
    const key = unwrapped.typeArguments?.params[0];
    return key === undefined || isBroadKey(key, environment, substitutions)
      ? "open dictionary"
      : null;
  }
  const next = followReference(unwrapped, name, target, environment);
  return next === null ? null : classifyBroadTarget(next, environment);
}

export function isKnownEvidenceExpression(expression: ESTree.Node): boolean {
  return KNOWN_EVIDENCE.has(unwrapExpression(expression).type);
}
