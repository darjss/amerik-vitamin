import type { ESTree } from "vite-plus/lint/plugins";

export const dottedName = (node: ESTree.Node | null | undefined) =>
  node?.type === "MemberExpression" &&
  node.object.type === "Identifier" &&
  node.property.type === "Identifier"
    ? `${node.object.name}.${node.property.name}`
    : undefined;

export const memberName = (node: ESTree.Node) =>
  node.type === "MemberExpression" && node.property.type === "Identifier"
    ? node.property.name
    : undefined;

export const lastName = (node: ESTree.Node) =>
  node.type === "Identifier" ? node.name : memberName(node);

export const keyName = (key: ESTree.Node) => {
  if (key.type === "Identifier") return key.name;

  return key.type === "Literal" ? String(key.value) : undefined;
};

export const readsCurrentDate = (node: ESTree.NewExpression) =>
  node.callee.type === "Identifier" && node.callee.name === "Date" && node.arguments.length === 0;
