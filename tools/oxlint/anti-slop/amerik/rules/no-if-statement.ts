import { defineRule } from "vite-plus/lint/plugins";

export const noIfStatementRule = defineRule({
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Disallow if statements in favor of Effect Match, Option, Result, and combinators.",
    },
    messages: {
      noIf: "Do not use `if` statements. Use Effect `Match.value`/`Match.valueTags`/`Match.exhaustive`, `Data.TaggedEnum` `$match`, `Option.fromNullishOr` + `Option.match`, `Result.match`, `Effect.filterOrFail`, `Effect.when`, `Array.filterMap`, or a trivial ternary.",
    },
  },
  create(context) {
    return {
      IfStatement(node) {
        context.report({ node, messageId: "noIf" });
      },
    };
  },
});
