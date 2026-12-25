import { defineRule } from "@oxlint/plugins";

import type { ESTree } from "@oxlint/plugins";

import { onEverySignature } from "../shared/ast.ts";
import {
  functionParameterBindingName,
  functionParameterTypeAnnotation,
} from "../shared/function-parameters.ts";
import { resolvedTypeMatches, typeEnvironment } from "../shared/type-alias-resolution.ts";

/** Ban the broad object type on function inputs, including local aliases to object. */
export const noObjectParametersRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow object function parameters; inputs must use an owner-provided type and be parsed at their boundary.",
    },
    messages: {
      objectParameter:
        "Parameter `{{parameter}}` uses the broad `object` type. Accept a named owner type; parse external input at its boundary before calling this function.",
    },
  },
  createOnce(context) {
    const resolvesToObject = (type: ESTree.TSType): boolean =>
      resolvedTypeMatches(
        type,
        typeEnvironment(context.sourceCode),
        (resolved) => resolved.type === "TSObjectKeyword",
      );

    return onEverySignature((node) => {
      for (const parameter of node.params) {
        const annotation = functionParameterTypeAnnotation(parameter);
        if (annotation === null || annotation === undefined) continue;
        if (!resolvesToObject(annotation.typeAnnotation)) continue;
        context.report({
          node: annotation.typeAnnotation,
          messageId: "objectParameter",
          data: { parameter: functionParameterBindingName(parameter, context.sourceCode) },
        });
      }
    });
  },
});
