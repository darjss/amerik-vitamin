import { defineRule } from "@oxlint/plugins";

import type { ESTree } from "@oxlint/plugins";

import { onEverySignature, typeReferenceName } from "../shared/ast.ts";
import { resolvedTypeMatches, typeEnvironment } from "../shared/type-alias-resolution.ts";

/** Ban function contracts that return unknown instead of a parsed domain type. */
export const noUnknownReturnsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow functions whose explicit return contract is unknown or Promise<unknown>.",
    },
    messages: {
      unknownReturn:
        "This function exposes `unknown` to its caller. Parse the value at its boundary and return a named domain type.",
    },
  },
  createOnce(context) {
    const resolvesToUnknown = (type: ESTree.TSType): boolean =>
      resolvedTypeMatches(type, typeEnvironment(context.sourceCode), (resolved, matches) => {
        if (resolved.type === "TSUnknownKeyword") return true;
        if (resolved.type !== "TSTypeReference") return false;
        const name = typeReferenceName(resolved);
        if (name !== "Promise" && name !== "PromiseLike") return false;
        const value = resolved.typeArguments?.params[0];
        return value !== undefined && matches(value);
      });

    return onEverySignature(({ returnType }) => {
      if (returnType === null || returnType === undefined) return;
      if (!resolvesToUnknown(returnType.typeAnnotation)) return;
      context.report({ node: returnType.typeAnnotation, messageId: "unknownReturn" });
    });
  },
});
