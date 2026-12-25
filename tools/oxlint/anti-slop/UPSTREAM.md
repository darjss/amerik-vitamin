# anti-slop provenance

- Source: https://github.com/dmmulroy/anti-slop
- Commit: `c44ef22ca116d0ba62a3ff663a0bd13a3f3fa40b`
- Copied from `skills/install-anti-slop/assets/anti-slop` with `skills/install-anti-slop/scripts/install.mjs`.
- Plugins registered in `lint.config.ts`: `anti-slop` (`index.ts`) and `anti-slop-effect` (`effect/index.ts`).
- This copy is ours. Change rules here, and record each change in this file.
- Deviations, none of which changes what an enabled rule reports:
  - `require-safety-comment-for-type-assertion` is gone. `lint.config.ts` never enabled it, and it contradicts `amerik/no-comments`.
  - `no-runtime-typeof` lost its unused `allowInTypeGuards` option.
  - `no-reflect-apply` and `no-reflect-get` share `rules/no-reflect-method.ts`.
  - The AST helpers that rules repeated live in `shared/ast.ts` and `shared/scope.ts`. `shared/type-alias-resolution.ts` holds one cached type environment per file.
  - `require-readable-spacing` holds its own matching. See `vendor/eslint-stylistic/UPSTREAM.md`.
- `amerik/` is not from upstream. It holds this repo's own rules, registered as the `amerik` plugin, and unlike the vendored files it is linted and formatted.
