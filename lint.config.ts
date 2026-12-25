import { antipattern, correctness } from "@effect/tsgo/oxlint-presets";
import solidV2Strict from "eslint-plugin-solid/configs/v2-strict";
import { defineConfig } from "oxlint";

const effectFiles = ["apps/**", "packages/**", "infra/**"];

const webFiles = ["apps/web/**", "apps/store/**"];

const agentIgnores = [".agent/**", ".agents/**", ".claude/**", ".codex/**", ".opencode/**"];

const generatedIgnores = [
  "**/file-routes.d.ts",
  "**/styled-system/**",
  "packages/db/migrations/**",
];

const vendoredIgnores = [
  "tools/oxlint/anti-slop/*.*",
  "tools/oxlint/anti-slop/{effect,rules,shared,vendor}/**",
];

export const formatIgnores = [
  ...agentIgnores,
  ...generatedIgnores,
  ...vendoredIgnores,
  "docs/private/**",
];

const effectErrorRules = {
  "effecttsgo/floating-effect": "error",
  "effecttsgo/floating-effect-in-vitest": "error",
  "effecttsgo/global-error-in-effect-catch": "error",
  "effecttsgo/missing-effect-context": "error",
  "effecttsgo/missing-effect-error": "error",
  "effecttsgo/missing-layer-context": "error",
  "effecttsgo/missing-star-in-yield-effect-gen": "error",
  "effecttsgo/outdated-api": "error",
  "effecttsgo/return-effect-in-gen": "error",
  "effecttsgo/run-effect-inside-effect": "error",
  "effecttsgo/try-catch-in-effect-gen": "error",
  "effecttsgo/unknown-in-effect-catch": "error",
} as const;

const levelNames = ["off", "warn", "error"] as const;

const solidRules = Object.fromEntries(
  Object.entries(solidV2Strict.rules).map(([name, level]) => [name, levelNames[level]]),
);

export const lint = defineConfig({
  ignorePatterns: [...agentIgnores, ...generatedIgnores, ...vendoredIgnores],
  jsPlugins: [
    { name: "vite-plus", specifier: "vite-plus/oxlint-plugin" },
    { name: "anti-slop", specifier: "./tools/oxlint/anti-slop/index.ts" },
    { name: "anti-slop-effect", specifier: "./tools/oxlint/anti-slop/effect/index.ts" },
    { name: "amerik", specifier: "./tools/oxlint/anti-slop/amerik/index.ts" },
    "@shadcn/lint",
  ],
  options: {
    denyWarnings: true,
    reportUnusedDisableDirectives: "error",
    typeAware: true,
    typeCheck: true,
  },
  overrides: [
    {
      files: effectFiles,
      rules: {
        ...antipattern.rules,
        ...correctness.rules,
        ...effectErrorRules,
        "effecttsgo/unstable-api-usage": "off",
        "amerik/no-direct-outbox-insert": "error",
        "amerik/no-if-statement": "error",
      },
    },
    {
      files: ["apps/api/src/**"],
      rules: {
        "amerik/no-unscoped-effect-promise": "error",
      },
    },
    {
      files: ["apps/api/src/index.ts", "infra/alchemy.run.ts", "packages/db/src/migrate.ts"],
      rules: { "effecttsgo/strict-effect-provide": "off" },
    },
    {
      files: ["packages/db/src/migrations.ts"],
      rules: {},
    },
    {
      files: webFiles,
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              {
                group: [
                  "@amerik/db",
                  "@amerik/db/*",
                  "drizzle-orm",
                  "drizzle-orm/*",
                  "alchemy",
                  "alchemy/*",
                  "@alchemy.run/*",
                ],
                message:
                  "apps/web and apps/store reach data through the Api RPC in @amerik/contracts.",
              },
            ],
          },
        ],
      },
    },
    {
      files: ["packages/contracts/**"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              {
                group: [
                  "@amerik/db",
                  "@amerik/db/*",
                  "drizzle-orm",
                  "drizzle-orm/*",
                  "alchemy",
                  "alchemy/*",
                  "@alchemy.run/*",
                  "cloudflare:*",
                ],
                message:
                  "packages/contracts holds wire types only, no database, infra or runtime imports.",
              },
            ],
          },
        ],
      },
    },
    {
      files: ["apps/api/infra/**"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              {
                group: ["../src", "../src/*"],
                message: "apps/api/infra must not import domain code from src.",
              },
            ],
          },
        ],
      },
    },
    {
      files: ["**/*.test.ts", "**/*.test.tsx"],
      rules: { "no-console": "error", "vitest/no-focused-tests": "error" },
    },
    {
      files: webFiles,
      jsPlugins: ["eslint-plugin-solid"],
      rules: { ...solidRules, "solid/reactivity": "error" },
    },
    {
      files: ["apps/store/src/**/*.tsx"],
      rules: {
        "shadcn/no-restyle": ["error", { allow: ["layout"] }],
        "shadcn/no-raw-colors": "error",
        "shadcn/no-arbitrary-values": ["error", { allow: ["layout"] }],
        "shadcn/no-unknown-classes": "error",
        "shadcn/no-inline-styles": "error",
        "shadcn/require-static-classes": "error",
      },
    },
    {
      files: ["apps/store/src/ui/**"],
      rules: {
        "shadcn/no-restyle": "off",
        "shadcn/require-static-classes": "off",
      },
    },
    {
      files: ["apps/store/src/frames/home-sections.tsx"],
      rules: {
        "shadcn/no-unknown-classes": [
          "error",
          {
            allow: [
              "hero-sun",
              "band",
              "pin",
              "lineup",
              "stage",
              "rack",
              "moves",
              "journey",
              "dusk",
              "town",
              "usa",
              "cloud",
              "crate",
              "inside",
              "front",
              "hopper",
              "lifted",
              "plane",
              "lowered",
              "route",
              "say",
              "say1",
              "say2",
              "say3",
            ],
          },
        ],
      },
    },
  ],
  plugins: ["typescript", "unicorn", "oxc", "vitest", "effecttsgo"],
  rules: {
    "max-lines": ["error", { max: 600, skipBlankLines: true, skipComments: true }],
    "vite-plus/prefer-vite-plus-imports": "error",
    "oxc/no-accumulating-spread": "error",
    "anti-slop/no-array-filter-map": "error",
    "anti-slop/no-reduce-accumulator-copy": "error",
    "anti-slop/no-chained-type-assertions": "error",
    "anti-slop/no-conditional-empty-object-spread": "error",
    "anti-slop/no-known-value-widening": "error",
    "anti-slop/no-module-mocking": "error",
    "anti-slop/no-object-parameters": "error",
    "anti-slop/no-reflect-apply": "error",
    "anti-slop/no-reflect-get": "error",
    "anti-slop/no-runtime-typeof": "error",
    "anti-slop/no-shape-in-symbol-names": "error",
    "anti-slop/no-unknown-parameters": "error",
    "anti-slop/no-unknown-returns": "error",
    "anti-slop/no-unknown-type-aliases": "error",
    "anti-slop/no-unsafe-dictionary-type": "error",
    "anti-slop/no-widen-then-assert": "error",
    "anti-slop/require-readable-spacing": "error",
    "anti-slop-effect/no-manual-effect-error-tag": "error",
    "anti-slop-effect/no-manual-tag-comparison": "error",
    "anti-slop-effect/no-manual-tagged-construction": "error",
    "anti-slop-effect/no-service-constructor-imports": "error",
    "anti-slop-effect/prefer-effect-match": "error",
    "amerik/no-client-only-payment": "error",
    "amerik/no-comments": "error",
    "amerik/no-hardcoded-store-config": "error",
    "amerik/no-localstorage-ops-state": "error",
    "amerik/no-rpc-permission-bypass": "error",
    "amerik/no-silent-ignore": "error",
    "amerik/no-sql-template": "error",
    "amerik/no-string-id": "error",
    "amerik/no-wall-clock-or-sleep-in-tests": "error",
    "amerik/one-clock": "error",
    "amerik/prefer-catch-tags": "error",
    "amerik/prefer-effect-fn": "error",
  },
  settings: {
    ...solidV2Strict.settings,
    shadcn: {
      componentImports: ["^(\\./|(\\.\\./)+)ui/"],
      note: "The store design system lives in apps/store/src/ui and the @theme block of apps/store/src/app.css. See docs/DESIGN-SYSTEM.md.",
    },
  },
});
