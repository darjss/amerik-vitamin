import { defineRule } from "@oxlint/plugins";

import {
  enclosingFunction,
  isFunctionNode,
  isTypeAssertion,
  unwrapExpression,
  type FunctionNode,
  type TypeAssertion,
} from "../shared/ast.ts";
import {
  classifyUnsafeDictionaryValue,
  classifyWideningTarget,
  isKnownEvidenceExpression,
  type WideningTarget,
} from "../shared/dictionary-types.ts";
import {
  containsUnknownType,
  functionParameterBindingName,
  functionParameterTypeAnnotation,
} from "../shared/function-parameters.ts";
import { isReassigned, resolveVariable } from "../shared/scope.ts";
import { typeEnvironment, type TypeEnvironment } from "../shared/type-alias-resolution.ts";

import type { ESTree, SourceCode, Variable } from "@oxlint/plugins";

function variableDeclarator(variable: Variable): ESTree.VariableDeclarator | null {
  const [definition] = variable.defs;
  return variable.defs.length === 1 &&
    definition?.type === "Variable" &&
    definition.node.type === "VariableDeclarator"
    ? definition.node
    : null;
}

function stableConstInitializer(variable: Variable): ESTree.Expression | null {
  const declarator = variableDeclarator(variable);
  return declarator?.parent.type === "VariableDeclaration" &&
    declarator.parent.kind === "const" &&
    !isReassigned(variable)
    ? declarator.init
    : null;
}

function hasKnownEvidence(
  sourceCode: SourceCode,
  expression: ESTree.Expression,
  visitedVariables = new Set<Variable>(),
): boolean {
  if (isKnownEvidenceExpression(expression)) return true;
  const unwrapped = unwrapExpression(expression);
  if (unwrapped.type !== "Identifier") return false;
  const variable = resolveVariable(sourceCode, unwrapped);
  if (variable === null || visitedVariables.has(variable)) return false;
  visitedVariables.add(variable);
  const initializer = stableConstInitializer(variable);
  return initializer !== null && hasKnownEvidence(sourceCode, initializer, visitedVariables);
}

function localFunctionForCall(
  sourceCode: SourceCode,
  callee: ESTree.Expression,
): FunctionNode | null {
  const unwrapped = unwrapExpression(callee);
  if (isFunctionNode(unwrapped)) return unwrapped;
  if (unwrapped.type !== "Identifier") return null;
  const variable = resolveVariable(sourceCode, unwrapped);
  if (variable === null || variable.defs.length !== 1) return null;
  const [definition] = variable.defs;
  if (definition?.type === "FunctionName" && isFunctionNode(definition.node)) {
    return definition.node;
  }
  const initializer = variableDeclarator(variable)?.init;
  if (!initializer) return null;
  const unwrappedInitializer = unwrapExpression(initializer);
  return isFunctionNode(unwrappedInitializer) ? unwrappedInitializer : null;
}

function variableTypeAnnotation(
  sourceCode: SourceCode,
  variable: Variable,
): ESTree.TSTypeAnnotation | null {
  const declarator = variableDeclarator(variable);
  if (declarator?.id.type === "Identifier") return declarator.id.typeAnnotation ?? null;
  const [definition] = variable.defs;
  if (
    variable.defs.length !== 1 ||
    definition?.type !== "Parameter" ||
    !isFunctionNode(definition.node)
  ) {
    return null;
  }
  const parameter = definition.node.params.find(
    (candidate) => functionParameterBindingName(candidate, sourceCode) === variable.name,
  );
  return parameter === undefined ? null : (functionParameterTypeAnnotation(parameter) ?? null);
}

function hasInformativeType(type: ESTree.TSType, environment: TypeEnvironment): boolean {
  return classifyUnsafeDictionaryValue(type, environment) === null;
}

function hasKnownCallArgumentEvidence(
  sourceCode: SourceCode,
  expression: ESTree.Expression,
  environment: TypeEnvironment,
  visitedVariables = new Set<Variable>(),
): boolean {
  const hasEvidence = (value: ESTree.Expression) =>
    hasKnownCallArgumentEvidence(sourceCode, value, environment, visitedVariables);
  if (
    expression.type === "ParenthesizedExpression" ||
    expression.type === "TSNonNullExpression" ||
    expression.type === "TSSatisfiesExpression"
  ) {
    return hasEvidence(expression.expression);
  }
  if (isTypeAssertion(expression)) {
    return hasInformativeType(expression.typeAnnotation, environment);
  }
  if (expression.type === "CallExpression") {
    const owner = localFunctionForCall(sourceCode, expression.callee);
    const returnType = owner?.returnType?.typeAnnotation;
    return returnType !== undefined && hasInformativeType(returnType, environment);
  }
  if (expression.type !== "Identifier") return isKnownEvidenceExpression(expression);
  const variable = resolveVariable(sourceCode, expression);
  if (variable === null || visitedVariables.has(variable)) return false;
  const annotation = variableTypeAnnotation(sourceCode, variable);
  if (annotation !== null) return hasInformativeType(annotation.typeAnnotation, environment);
  visitedVariables.add(variable);
  const initializer = stableConstInitializer(variable);
  return initializer !== null && hasEvidence(initializer);
}

function typePredicateSubjectIndex(sourceCode: SourceCode, owner: FunctionNode): number {
  const predicate = owner.returnType?.typeAnnotation;
  if (predicate?.type !== "TSTypePredicate" || predicate.parameterName.type !== "Identifier") {
    return -1;
  }
  const predicateParameterName = predicate.parameterName.name;
  return owner.params.findIndex(
    (parameter) => functionParameterBindingName(parameter, sourceCode) === predicateParameterName,
  );
}

function sourceKeyName(sourceCode: SourceCode, key: ESTree.PropertyKey): string {
  if (key.type === "Identifier" || key.type === "PrivateIdentifier") return key.name;
  if (key.type === "Literal") return String(key.value);
  return sourceCode.getText(key);
}

function functionName(sourceCode: SourceCode, owner: FunctionNode | null): string {
  if (owner === null) return "anonymous function";
  if (owner.id !== null) return owner.id.name;
  const { parent } = owner;
  if (parent.type === "VariableDeclarator" && parent.id.type === "Identifier") {
    return parent.id.name;
  }
  if (parent.type === "MethodDefinition") return sourceKeyName(sourceCode, parent.key);
  return "anonymous function";
}

function isEmptyAccumulator(expression: ESTree.Expression, target: WideningTarget): boolean {
  if (target !== "open dictionary" && target !== "generic container") return false;
  const unwrapped = unwrapExpression(expression);
  return unwrapped.type === "ObjectExpression" && unwrapped.properties.length === 0;
}

/** Detect sound syntactic cases where a known value is explicitly widened and loses evidence. */
export const noKnownValueWideningRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow syntactically established values from flowing into explicitly broad or anonymous target types that discard useful evidence.",
    },
    messages: {
      widening:
        "The explicit {{target}} type on {{subject}} discards known type evidence. Keep inference, validate with `satisfies`, or use a named owner contract.",
    },
  },
  createOnce(context) {
    const reportFlow = (
      expression: ESTree.Expression | null,
      type: ESTree.TSType | undefined,
      subject: string,
    ) => {
      if (expression === null || type === undefined) return;
      const target = classifyWideningTarget(type, typeEnvironment(context.sourceCode));
      if (target === null || isEmptyAccumulator(expression, target)) return;
      if (!hasKnownEvidence(context.sourceCode, expression)) return;
      context.report({ node: expression, messageId: "widening", data: { subject, target } });
    };

    const checkProperty = (node: ESTree.PropertyDefinition | ESTree.AccessorProperty) =>
      reportFlow(
        node.value,
        node.typeAnnotation?.typeAnnotation,
        `property \`${sourceKeyName(context.sourceCode, node.key)}\``,
      );

    const checkReturn = (value: ESTree.Expression | null, owner: FunctionNode | null) =>
      reportFlow(
        value,
        owner?.returnType?.typeAnnotation,
        `return value of \`${functionName(context.sourceCode, owner)}\``,
      );

    const checkAssertion = (node: TypeAssertion) => {
      if (isTypeAssertion(node.parent)) return;
      reportFlow(node.expression, node.typeAnnotation, "assertion");
    };

    return {
      VariableDeclarator({ id, init }) {
        if (id.type !== "Identifier") return;
        reportFlow(init, id.typeAnnotation?.typeAnnotation, `binding \`${id.name}\``);
      },
      PropertyDefinition: checkProperty,
      AccessorProperty: checkProperty,
      AssignmentExpression(node) {
        if (node.operator !== "=" || node.left.type !== "Identifier") return;
        const variable = resolveVariable(context.sourceCode, node.left);
        const id = variable === null ? undefined : variableDeclarator(variable)?.id;
        if (id?.type !== "Identifier") return;
        reportFlow(node.right, id.typeAnnotation?.typeAnnotation, `binding \`${id.name}\``);
      },
      CallExpression(node) {
        const { sourceCode } = context;
        const owner = localFunctionForCall(sourceCode, node.callee);
        if (owner === null) return;
        const parameterIndex = typePredicateSubjectIndex(sourceCode, owner);
        const parameter = owner.params[parameterIndex];
        const argument = node.arguments[parameterIndex];
        if (parameter === undefined || argument === undefined || argument.type === "SpreadElement") {
          return;
        }
        const parameterType = functionParameterTypeAnnotation(parameter)?.typeAnnotation;
        if (parameterType === undefined || !containsUnknownType(parameterType)) return;
        if (!hasKnownCallArgumentEvidence(sourceCode, argument, typeEnvironment(sourceCode))) {
          return;
        }
        context.report({
          node: argument,
          messageId: "widening",
          data: {
            subject: `argument for parameter \`${functionParameterBindingName(parameter, sourceCode)}\` of \`${functionName(sourceCode, owner)}\``,
            target: "unknown",
          },
        });
      },
      ReturnStatement(node) {
        checkReturn(node.argument, enclosingFunction(node));
      },
      ArrowFunctionExpression(node) {
        if (node.body.type !== "BlockStatement") checkReturn(node.body, node);
      },
      TSAsExpression: checkAssertion,
      TSTypeAssertion: checkAssertion,
    };
  },
});
