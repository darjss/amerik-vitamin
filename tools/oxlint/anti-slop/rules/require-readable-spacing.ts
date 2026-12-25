// Adapted from ESLint Stylistic's padding-line-between-statements.
// See ../vendor/eslint-stylistic/UPSTREAM.md and LICENSE.
import type { Comment, CreateRule, ESTree, SourceCode, Token } from "@oxlint/plugins";

import { isFunctionNode } from "../shared/ast.ts";

const CONTROL_FLOW = new Set([
  "DoWhileStatement",
  "ForInStatement",
  "ForOfStatement",
  "ForStatement",
  "IfStatement",
  "ReturnStatement",
  "SwitchStatement",
  "TryStatement",
  "WhileStatement",
]);

const STATEMENT_LISTS = new Set([
  "BlockStatement",
  "Program",
  "StaticBlock",
  "SwitchCase",
  "SwitchStatement",
  "TSInterfaceBody",
  "TSModuleBlock",
  "TSTypeLiteral",
]);

const DECLARATION_KEYWORDS = new Map([
  ["ClassDeclaration", "class"],
  ["TSInterfaceDeclaration", "interface"],
  ["TSTypeAliasDeclaration", "type"],
]);

const isTokenOnSameLine = (left: Token | Comment, right: Token | Comment | ESTree.Node) =>
  left.loc.end.line === right.loc.start.line;

const isSingleLine = (node: ESTree.Node) => node.loc.start.line === node.loc.end.line;

const isSemicolon = (token: Token | Comment) => token.type === "Punctuator" && token.value === ";";

const startsWith = (node: ESTree.Node, keyword: string, sourceCode: SourceCode) =>
  sourceCode.getFirstToken(node)?.value === keyword;

const skipChain = (node: ESTree.Expression) =>
  node.type === "ChainExpression" ? node.expression : node;

function isImmediatelyInvokedFunction(node: ESTree.Node): boolean {
  if (node.type !== "ExpressionStatement") return false;
  let expression: ESTree.Expression = skipChain(node.expression);
  if (expression.type === "UnaryExpression") expression = skipChain(expression.argument);
  if (expression.type !== "CallExpression") return false;
  let callee: ESTree.Node | undefined = expression.callee;
  while (callee?.type === "SequenceExpression") callee = callee.expressions.at(-1);
  return callee !== undefined && isFunctionNode(callee);
}

/** A statement whose last token closes a block, or that runs a function in place. */
function isBlockLike(node: ESTree.Node, sourceCode: SourceCode): boolean {
  if (node.type === "DoWhileStatement" && node.body.type === "BlockStatement") return true;
  if (isImmediatelyInvokedFunction(node)) return true;
  const lastToken = sourceCode.getLastToken(node, (token) => !isSemicolon(token));
  if (lastToken?.type !== "Punctuator" || lastToken.value !== "}") return false;
  const owner = sourceCode.getNodeByRangeIndex(lastToken.range[0]);
  return owner?.type === "BlockStatement" || owner?.type === "SwitchStatement";
}

function isMultilineVariable(node: ESTree.Node, sourceCode: SourceCode): boolean {
  if (node.type !== "VariableDeclaration" || isSingleLine(node)) return false;
  return node.kind.endsWith("using") || startsWith(node, node.kind, sourceCode);
}

/** Statements that keep a blank line on both sides. */
function standsAlone(node: ESTree.Node, sourceCode: SourceCode): boolean {
  if (node.parent?.type === "Program" && node.type !== "ImportDeclaration") return true;
  if (node.type === "FunctionDeclaration" || isMultilineVariable(node, sourceCode)) return true;
  const keyword = DECLARATION_KEYWORDS.get(node.type);
  return keyword !== undefined && startsWith(node, keyword, sourceCode);
}

function declaredFunctionType(node: ESTree.Node): string | undefined {
  return node.type === "ExportNamedDeclaration" ? node.declaration?.type : node.type;
}

function areOverloads(prev: ESTree.Node, next: ESTree.Node): boolean {
  const nextType = declaredFunctionType(next);
  return (
    declaredFunctionType(prev) === "TSDeclareFunction" &&
    (nextType === "TSDeclareFunction" || nextType === "FunctionDeclaration")
  );
}

function skipLabels(node: ESTree.Node): ESTree.Node {
  let current = node;
  while (current.type === "LabeledStatement") current = current.body;
  return current;
}

function needsBlankLine(
  prevNode: ESTree.Node,
  nextNode: ESTree.Node,
  sourceCode: SourceCode,
): boolean {
  const prev = skipLabels(prevNode);
  const next = skipLabels(nextNode);
  if (areOverloads(prev, next)) return false;
  if (prev.type === "ImportDeclaration") return next.type !== "ImportDeclaration";
  return (
    CONTROL_FLOW.has(next.type) ||
    standsAlone(prev, sourceCode) ||
    standsAlone(next, sourceCode) ||
    isBlockLike(prev, sourceCode)
  );
}

/**
 * Get the last token, ignoring a semicolon that belongs to the next line:
 *
 *     foo()
 *     ;[1, 2, 3].forEach(bar)
 */
function getActualLastToken(node: ESTree.Node, sourceCode: SourceCode): Token {
  const semiToken = sourceCode.getLastToken(node)!;
  const prevToken = sourceCode.getTokenBefore(semiToken);
  const nextToken = sourceCode.getTokenAfter(semiToken);
  const isSemicolonLessStyle =
    prevToken &&
    nextToken &&
    prevToken.range[0] >= node.range[0] &&
    isSemicolon(semiToken) &&
    !isTokenOnSameLine(prevToken, semiToken) &&
    isTokenOnSameLine(semiToken, nextToken);
  return isSemicolonLessStyle ? prevToken : semiToken;
}

function hasBlankLineBetween(
  prevNode: ESTree.Node,
  nextNode: ESTree.Node,
  sourceCode: SourceCode,
): boolean {
  let prevToken: Token | Comment = getActualLastToken(prevNode, sourceCode);
  while (prevToken.range[0] < nextNode.range[0]) {
    const token: Token | Comment = sourceCode.getTokenAfter(prevToken, { includeComments: true })!;
    if (token.loc.start.line - prevToken.loc.end.line >= 2) return true;
    prevToken = token;
  }
  return false;
}

/** Restore structural blank lines with whitespace-only fixes; keep local short bindings and overloads grouped. */
export const requireReadableSpacingRule: CreateRule = {
  meta: {
    type: "layout",
    docs: {
      description: "Require readable spacing between declarations and logical statement groups.",
    },
    fixable: "whitespace",
    schema: [],
    messages: { expectedBlankLine: "Expected blank line before this statement." },
  },
  create(context) {
    const { sourceCode } = context;
    const previousStatements: (ESTree.Node | null)[] = [];

    const enterScope = () => {
      previousStatements.push(null);
    };
    const exitScope = () => {
      previousStatements.pop();
    };

    const reportMissingBlankLine = (prevNode: ESTree.Node, nextNode: ESTree.Node) => {
      const { start } = nextNode.loc;
      context.report({
        node: nextNode,
        messageId: "expectedBlankLine",
        loc: isSingleLine(nextNode)
          ? nextNode.loc
          : { start, end: { line: start.line, column: sourceCode.lines[start.line - 1]!.length } },
        fix(fixer) {
          let prevToken: Token | Comment = getActualLastToken(prevNode, sourceCode);
          const nextToken =
            sourceCode.getFirstTokenBetween(prevToken, nextNode, {
              includeComments: true,
              // Skip trailing comments so the blank line lands after the last one.
              filter(token) {
                if (!isTokenOnSameLine(prevToken, token)) return true;
                prevToken = token;
                return false;
              },
            }) ?? nextNode;
          return fixer.insertTextAfter(
            prevToken,
            isTokenOnSameLine(prevToken, nextToken) ? "\n\n" : "\n",
          );
        },
      });
    };

    const verify = (node: ESTree.Node) => {
      if (!node.parent || !STATEMENT_LISTS.has(node.parent.type)) return;
      const prevNode = previousStatements.at(-1);
      previousStatements[previousStatements.length - 1] = node;
      if (
        prevNode &&
        needsBlankLine(prevNode, node, sourceCode) &&
        !hasBlankLineBetween(prevNode, node, sourceCode)
      ) {
        reportMissingBlankLine(prevNode, node);
      }
    };

    const verifyThenEnterScope = (node: ESTree.Node) => {
      verify(node);
      enterScope();
    };

    return {
      Program: enterScope,
      "Program:exit": exitScope,
      BlockStatement: enterScope,
      "BlockStatement:exit": exitScope,
      SwitchStatement: enterScope,
      "SwitchStatement:exit": exitScope,
      SwitchCase: verifyThenEnterScope,
      "SwitchCase:exit": exitScope,
      StaticBlock: enterScope,
      "StaticBlock:exit": exitScope,
      TSInterfaceBody: enterScope,
      "TSInterfaceBody:exit": exitScope,
      TSModuleBlock: enterScope,
      "TSModuleBlock:exit": exitScope,
      TSTypeLiteral: enterScope,
      "TSTypeLiteral:exit": exitScope,
      TSDeclareFunction: verifyThenEnterScope,
      "TSDeclareFunction:exit": exitScope,
      TSMethodSignature: verifyThenEnterScope,
      "TSMethodSignature:exit": exitScope,
      ":statement": verify,
    };
  },
};
