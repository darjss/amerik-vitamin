import { cloudflare } from "@cloudflare/vite-plugin";
import { fileRoutes } from "filesystem-routing/vite";
import solid from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite-plus";
import type { Plugin } from "vite-plus";

const INLINE_CSS_VIRTUAL_ID = "virtual:amerik-inline-css";

const INLINE_CSS_RESOLVED_ID = `\0${INLINE_CSS_VIRTUAL_ID}`;

const inlineStoreCssPlugin = (): Plugin => {
  let captured = { href: "", css: "" };
  let capturedHome = { href: "", css: "" };

  return {
    name: "amerik-inline-store-css",
    sharedDuringBuild: true,
    resolveId(id) {
      return id === INLINE_CSS_VIRTUAL_ID ? INLINE_CSS_RESOLVED_ID : undefined;
    },
    load(id) {
      return id === INLINE_CSS_RESOLVED_ID
        ? `export const inlineCss = ${JSON.stringify(captured)};\nexport const homeCss = ${JSON.stringify(capturedHome)};`
        : undefined;
    },
    generateBundle(_options, bundle) {
      const findCss = (prefix: string, fallback: { href: string; css: string }) => {
        const entry =
          this.environment.name === "client"
            ? Object.values(bundle).find(
                (item) =>
                  item.type === "asset" &&
                  item.fileName.startsWith(prefix) &&
                  item.fileName.endsWith(".css"),
              )
            : undefined;

        return entry && entry.type === "asset"
          ? {
              href: `/${entry.fileName}`,
              css:
                entry.source instanceof Uint8Array
                  ? new TextDecoder().decode(entry.source)
                  : entry.source,
            }
          : fallback;
      };

      captured = findCss("assets/virtual_solid-ssr-entry-client-", captured);
      capturedHome = findCss("assets/index-", capturedHome);
    },
  };
};

const workerSsr =
  process.env.ALCHEMY_CLOUDFLARE_VITE_INJECTED === "1"
    ? []
    : [cloudflare({ viteEnvironment: { name: "ssr" } })];

export default defineConfig({
  environments: {
    client: {
      build: {
        target: "es2023",
        rolldownOptions: {
          external: [/^cloudflare:/u],
          optimization: {
            inlineConst: true,
            pifeForModuleWrappers: true,
          },
          output: {
            codeSplitting: {
              groups: [
                {
                  name: "store-core",
                  test: /[\\/]src[\\/](?:lib[\\/](?:cart\.tsx|bundle-price\.ts|device-store\.ts|page-turn\.ts|after-load\.ts)|frames[\\/](?:reads\.ts|store-actions\.ts|catalog-frame\.tsx)|components[\\/]Crash\.tsx)(?:\?|$)/u,
                  priority: 20,
                },
                {
                  name: "store-shared",
                  test: /(?:[\\/]src[\\/](?:ui[\\/](?:Art|Button|Form|Loader|Text)\.tsx|components[\\/]SearchForm\.tsx|lib[\\/](?:navigation|quick-add|search-words|seo|store-format)\.ts)|[\\/]sdk[\\/]src[\\/]format\.ts|[\\/]unpic[\\/])/u,
                  priority: 10,
                },
              ],
            },
          },
        },
      },
    },
    ssr: { build: { rolldownOptions: { external: [/^cloudflare:/u] } } },
  },
  plugins: [
    ...workerSsr,
    tailwindcss(),
    inlineStoreCssPlugin(),
    solid({
      extensions: [".jsx", ".tsx"],
      ssr: true,
      serverFunctions: { components: true, devMiddleware: false },
      start: { middleware: "./src/middleware.ts", renderMode: "async" },
    }),
    fileRoutes({ httpMethods: true, types: true }),
  ],
  root: import.meta.dirname,
  server: {
    host: "127.0.0.1",
    port: 3002,
  },
});
