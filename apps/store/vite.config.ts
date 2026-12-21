import { cloudflare } from "@cloudflare/vite-plugin";
import { fileRoutes } from "filesystem-routing/vite";
import solid from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite-plus";

const workerSsr =
  process.env.ALCHEMY_CLOUDFLARE_VITE_INJECTED === "1"
    ? []
    : [cloudflare({ viteEnvironment: { name: "ssr" } })];

export default defineConfig({
  optimizeDeps: { exclude: ["@ui-sdk/core"] },
  environments: {
    client: { build: { rolldownOptions: { external: [/^cloudflare:/u] } } },
    ssr: { build: { rolldownOptions: { external: [/^cloudflare:/u] } } },
  },
  plugins: [
    ...workerSsr,
    tailwindcss(),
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
