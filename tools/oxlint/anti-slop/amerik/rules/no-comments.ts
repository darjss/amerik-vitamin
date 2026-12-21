import { defineRule } from "vite-plus/lint/plugins";

export const noCommentsRule = defineRule({
  meta: {
    type: "suggestion",
    docs: {
      description: "Disallow all line and block comments except .d.ts reference directives.",
    },
    messages: {
      noComment: "Comments are banned. Explain intent with names, types, schemas, or docs/.",
    },
  },
  create(context) {
    const isDeclarationFile = context.filename.replaceAll("\\", "/").endsWith(".d.ts");

    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          const isTripleSlashReference =
            isDeclarationFile &&
            comment.type === "Line" &&
            comment.value.startsWith("/ <reference ");

          if (isTripleSlashReference) continue;

          context.report({ loc: comment.loc, messageId: "noComment" });
        }
      },
    };
  },
});
