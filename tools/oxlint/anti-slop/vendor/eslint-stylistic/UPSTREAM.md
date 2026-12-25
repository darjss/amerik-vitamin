# Adapted from padding-line-between-statements

Source: [ESLint Stylistic](https://github.com/eslint-stylistic/eslint-stylistic), commit `435c3ea0fd26a5fef9042c4b36b6e165fbbf8d08`, `packages/eslint-plugin/rules/padding-line-between-statements`.

`../../rules/require-readable-spacing.ts` is derived from that rule. The rule is MIT-licensed, so `LICENSE` stays here verbatim with both the OpenJS Foundation and ESLint Stylistic notices.

It is no longer a configurable copy. It keeps upstream's scope tracking, block-like and IIFE matching, semicolon-less handling, comment-aware insertion and diagnostic text, and drops what our one fixed policy never reached: the `never` mode, selectors, the option schema and the statement types we do not name. The policy is `needsBlankLine`. It adds spacing without collapsing existing blank lines, and keeps short local bindings, consecutive imports, and adjacent overloads grouped.

To take an upstream fix, compare the upstream rule against the commit above and port the relevant part by hand.
